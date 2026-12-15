/**
 * Vet Circle Clinical Community Store
 *
 * Strictly restricted to academic & veterinary roles (`vet_student`, `intern_vet`, `reg_vet`).
 * Point-free design: ZERO points awarded for posts, comments, or Expert Solution pins.
 */

import { toDbUserRole } from './roleAccessControl.js'
import { validateBookContributionImageFile } from './bookContributionsStore.js'
import { BASELINE_DISEASE_CHAPTERS } from './handbookChaptersStore.js'

export const VET_CIRCLE_POSTS_STORAGE_KEY = 'poultrymedix_vet_circle_posts_v1'
export const VET_CIRCLE_BOOKMARKS_PREFIX = 'poultrymedix_vet_circle_bookmarks_v1'
export const POULTRYMEDIX_VET_CIRCLE_UPDATED_EVENT = 'poultrymedix:vet-circle-updated'
export const VET_CIRCLE_CHANNEL = 'poultrymedix_vet_circle_sync'
export const VET_CIRCLE_MEDIA_BUCKET = 'vet-circle-media'

export const VET_CIRCLE_CATEGORIES = [
  'Case Discussion',
  'Pharmacology & Drug Mechanism',
  'Necropsy & Pathology',
  'Field Experience',
  'Resource Share',
]

const ACADEMIC_DB_ROLES = new Set(['vet_student', 'intern_vet', 'reg_vet'])

export function canAccessVetCircle(role = 'FARMER') {
  return ACADEMIC_DB_ROLES.has(toDbUserRole(role))
}

// No sample posts: the feed shows only what members post (Supabase vet_circle_posts, or posts made
// in this browser). IDs of the old demo posts are stripped from saved browser data.
export const BASELINE_VET_CIRCLE_POSTS = Object.freeze([])
const LEGACY_DEMO_POST_IDS = new Set([
  'vc-post-pm-colibacillosis-1',
  'vc-post-pharm-withdrawal-2',
  'vc-post-case-coccidiosis-3',
])

function withoutDemoPosts(list) {
  return (Array.isArray(list) ? list : []).filter((post) => post && !LEGACY_DEMO_POST_IDS.has(post.id))
}

let memoryPosts = null

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function broadcastUpdate(detail = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(POULTRYMEDIX_VET_CIRCLE_UPDATED_EVENT, { detail }))
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(VET_CIRCLE_CHANNEL)
      ch.postMessage({ type: 'vet-circle-updated', ...detail })
      ch.close()
    } catch {
      // Ignore broadcast restriction
    }
  }
}

export function loadLocalVetCirclePosts() {
  const storage = getStorage()
  if (!storage) {
    if (!memoryPosts) memoryPosts = []
    return memoryPosts
  }
  try {
    const raw = storage.getItem(VET_CIRCLE_POSTS_STORAGE_KEY)
    if (!raw) return []
    return withoutDemoPosts(JSON.parse(raw))
  } catch {
    return []
  }
}

function saveLocalVetCirclePosts(posts) {
  const clean = (Array.isArray(posts) ? posts : []).slice(0, 120)
  memoryPosts = clean
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(VET_CIRCLE_POSTS_STORAGE_KEY, JSON.stringify(clean))
    } catch {
      // Fallback safely to memory
    }
  }
  broadcastUpdate({ count: clean.length })
  return clean
}

export function getBookmarkStorageKey(userId = 'local-academic') {
  return `${VET_CIRCLE_BOOKMARKS_PREFIX}_${String(userId || 'local-academic').trim() || 'local-academic'}`
}

const memoryBookmarks = new Map()

export function loadVetCircleBookmarks(userId = 'local-academic') {
  const key = getBookmarkStorageKey(userId)
  const storage = getStorage()
  if (!storage) {
    return new Set(memoryBookmarks.get(key) || [])
  }
  try {
    const raw = storage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set(memoryBookmarks.get(key) || [])
  }
}

export function toggleVetCircleBookmark(userId = 'local-academic', postId) {
  if (!postId) return loadVetCircleBookmarks(userId)
  const key = getBookmarkStorageKey(userId)
  const next = loadVetCircleBookmarks(userId)
  if (next.has(postId)) next.delete(postId)
  else next.add(postId)
  const arr = Array.from(next)
  memoryBookmarks.set(key, arr)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(key, JSON.stringify(arr))
    } catch {
      // Ignore quota
    }
  }
  broadcastUpdate({ bookmarkUserId: userId })
  return next
}

export async function fetchVetCircleFeedWithFallback(supabaseClient = null) {
  const localPosts = loadLocalVetCirclePosts()
  if (!supabaseClient) return localPosts

  try {
    const { data: postRows, error } = await supabaseClient
      .from('vet_circle_posts')
      .select(`
        id, author_id, category, title, content, image_urls, linked_disease_id, pinned_comment_id, created_at,
        author:profiles!vet_circle_posts_author_id_fkey(id, full_name, role, university_name, bvc_reg_no),
        comments:vet_circle_comments(
          id, post_id, author_id, content, created_at,
          author:profiles!vet_circle_comments_author_id_fkey(id, full_name, role, university_name, bvc_reg_no)
        )
      `)
      .order('created_at', { ascending: false })
      .limit(50)

    if (error || !Array.isArray(postRows)) return localPosts

    const remoteNormalized = postRows.map((row) => ({
      id: row.id,
      author_id: row.author_id,
      author_name: row.author?.full_name || 'Veterinary Member',
      author_role: toDbUserRole(row.author?.role || 'vet_student'),
      author_meta: row.author?.bvc_reg_no || row.author?.university_name || '',
      category: row.category,
      title: row.title,
      content: row.content,
      image_urls: Array.isArray(row.image_urls) ? row.image_urls : [],
      linked_disease_id: row.linked_disease_id || null,
      pinned_comment_id: row.pinned_comment_id || null,
      created_at: row.created_at,
      syncedToSupabase: true,
      comments: Array.isArray(row.comments)
        ? [...row.comments]
            .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
            .map((c) => ({
              id: c.id,
              post_id: c.post_id,
              author_id: c.author_id,
              author_name: c.author?.full_name || 'Veterinary Peer',
              author_role: toDbUserRole(c.author?.role || 'vet_student'),
              author_meta: c.author?.bvc_reg_no || c.author?.university_name || '',
              content: c.content,
              created_at: c.created_at,
            }))
        : [],
    }))

    const remoteIds = new Set(remoteNormalized.map((r) => r.id))
    return [...remoteNormalized, ...localPosts.filter((l) => !remoteIds.has(l.id) && !l.syncedToSupabase)]
  } catch {
    return localPosts
  }
}

export async function createVetCirclePost({
  supabaseClient = null,
  role = 'FARMER',
  authorId = '',
  authorName = '',
  authorMeta = '',
  category = 'Case Discussion',
  title = '',
  content = '',
  files = [],
  previewDataUrls = [],
  linkedDiseaseId = null,
  language = 'en',
} = {}) {
  if (!canAccessVetCircle(role)) {
    throw new Error('Unauthorized: Vet Circle is strictly limited to Vet Students, Intern Doctors, and Registered Veterinarians.')
  }

  const cleanCategory = VET_CIRCLE_CATEGORIES.includes(category) ? category : VET_CIRCLE_CATEGORIES[0]
  const cleanTitle = String(title || '').trim()
  const cleanContent = String(content || '').trim()

  if (cleanTitle.length < 3 || cleanContent.length < 8) {
    return {
      ok: false,
      error: language === 'bn'
        ? 'পোস্টের শিরোনাম (কমপক্ষে ৩ অক্ষর) এবং বিস্তারিত আলোচনা (৮ অক্ষর+) লিখুন।'
        : 'Please provide a descriptive title (3+ chars) and clinical discussion content (8+ chars).',
    }
  }

  const fileList = Array.isArray(files) ? files : []
  for (const f of fileList) {
    const check = validateBookContributionImageFile(f, language)
    if (!check.ok) return { ok: false, error: check.error }
  }

  let resolvedImageUrls = Array.isArray(previewDataUrls) ? previewDataUrls.filter(Boolean).slice(0, 6) : []
  let insertedRow = null
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(authorId || ''))

  if (supabaseClient && isUuid) {
    try {
      const { data: sessionRes } = await supabaseClient.auth.getSession()
      const authUid = sessionRes?.session?.user?.id
      if (authUid) {
        const uploadedPaths = []
        for (const f of fileList.slice(0, 6)) {
          const ext = String(f.name || 'img.jpg').split('.').pop()?.toLowerCase() || 'jpg'
          const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg'
          const path = `${authUid}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`
          const { error: upErr } = await supabaseClient.storage
            .from(VET_CIRCLE_MEDIA_BUCKET)
            .upload(path, f, { contentType: f.type, upsert: false })
          if (!upErr) {
            uploadedPaths.push(`${VET_CIRCLE_MEDIA_BUCKET}/${path}`)
          }
        }
        if (uploadedPaths.length > 0) resolvedImageUrls = uploadedPaths

        const { data, error } = await supabaseClient
          .from('vet_circle_posts')
          .insert({
            author_id: authUid,
            category: cleanCategory,
            title: cleanTitle,
            content: cleanContent,
            image_urls: resolvedImageUrls,
            linked_disease_id: linkedDiseaseId || null,
          })
          .select('*')
          .single()

        if (!error && data) insertedRow = data
      }
    } catch {
      // Fallback cleanly to local academic store
    }
  }

  const dbRole = toDbUserRole(role)
  const newPost = {
    id: insertedRow?.id || `vc-post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    author_id: insertedRow?.author_id || authorId || `local-${dbRole}`,
    author_name: authorName || (dbRole === 'reg_vet' ? 'Registered Veterinarian' : dbRole === 'intern_vet' ? 'Intern Doctor' : 'Vet Student'),
    author_role: dbRole,
    author_meta: authorMeta || '',
    category: cleanCategory,
    title: cleanTitle,
    content: cleanContent,
    image_urls: resolvedImageUrls,
    linked_disease_id: linkedDiseaseId || null,
    pinned_comment_id: null,
    created_at: insertedRow?.created_at || new Date().toISOString(),
    syncedToSupabase: Boolean(insertedRow),
    pointsAwarded: 0, // Point-free academic platform
    comments: [],
  }

  const current = loadLocalVetCirclePosts()
  saveLocalVetCirclePosts([newPost, ...current])
  return { ok: true, post: newPost }
}

export async function addVetCircleComment({
  supabaseClient = null,
  role = 'FARMER',
  postId = '',
  authorId = '',
  authorName = '',
  authorMeta = '',
  content = '',
} = {}) {
  if (!canAccessVetCircle(role)) {
    throw new Error('Unauthorized: only academic/veterinary roles may comment in Vet Circle.')
  }
  const cleanContent = String(content || '').trim()
  if (!postId || !cleanContent) {
    return { ok: false, error: 'Comment content cannot be empty.' }
  }

  const dbRole = toDbUserRole(role)
  let remoteComment = null
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(authorId || ''))
  const isPostUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(postId || ''))

  if (supabaseClient && isUuid && isPostUuid) {
    try {
      const { data, error } = await supabaseClient
        .from('vet_circle_comments')
        .insert({
          post_id: postId,
          author_id: authorId,
          content: cleanContent,
        })
        .select('*')
        .single()
      if (!error && data) remoteComment = data
    } catch {
      // Fallback cleanly
    }
  }

  const comment = {
    id: remoteComment?.id || `vc-cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    post_id: postId,
    author_id: remoteComment?.author_id || authorId || `local-${dbRole}`,
    author_name: authorName || (dbRole === 'reg_vet' ? 'Registered Veterinarian' : dbRole === 'intern_vet' ? 'Intern Doctor' : 'Vet Student'),
    author_role: dbRole,
    author_meta: authorMeta || '',
    content: cleanContent,
    created_at: remoteComment?.created_at || new Date().toISOString(),
    pointsAwarded: 0, // Point-free academic recognition
  }

  const posts = loadLocalVetCirclePosts()
  const next = posts.map((p) => (
    p.id === postId
      ? { ...p, comments: [...(p.comments || []), comment] }
      : p
  ))
  saveLocalVetCirclePosts(next)
  return { ok: true, comment }
}

/**
 * Allows post author, verified reg_vet, or moderator/admin to pin a `reg_vet`
 * comment as the top "Expert Solution" badge (academic recognition only, 0 points).
 */
export async function pinExpertSolutionComment({
  supabaseClient = null,
  postId = '',
  commentId = '',
  actorRole = 'FARMER',
  actorId = '',
  isModerator = false,
} = {}) {
  const posts = loadLocalVetCirclePosts()
  const post = posts.find((p) => p.id === postId)
  if (!post) throw new Error('Vet Circle post not found.')

  const isPostAuthor = Boolean(actorId && post.author_id === actorId)
  const actorDbRole = toDbUserRole(actorRole)
  if (!isPostAuthor && !isModerator && actorDbRole !== 'reg_vet') {
    throw new Error('Unauthorized: only the post author, Registered Veterinarian, or moderator may pin Expert Solutions.')
  }

  if (commentId) {
    const targetCmt = (post.comments || []).find((c) => c.id === commentId)
    if (!targetCmt) {
      throw new Error('Target comment does not belong to this post.')
    }
    if (toDbUserRole(targetCmt.author_role) !== 'reg_vet') {
      throw new Error('Only Registered Veterinarian (reg_vet) responses may be pinned as an Expert Solution.')
    }
  }

  const nextPinnedId = post.pinned_comment_id === commentId ? null : (commentId || null)

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(postId))) {
    try {
      await supabaseClient
        .from('vet_circle_posts')
        .update({ pinned_comment_id: nextPinnedId })
        .eq('id', postId)
    } catch {
      // Fallback cleanly
    }
  }

  const nextPosts = posts.map((p) => (
    p.id === postId ? { ...p, pinned_comment_id: nextPinnedId } : p
  ))
  saveLocalVetCirclePosts(nextPosts)
  return { ok: true, pinnedCommentId: nextPinnedId }
}

export function filterVetCirclePosts({
  posts = [],
  query = '',
  category = 'All',
  bookmarkedOnly = false,
  bookmarkSet = new Set(),
  chapters = BASELINE_DISEASE_CHAPTERS,
} = {}) {
  const q = String(query || '').trim().toLowerCase()
  const chapterMap = new Map((chapters || []).map((c) => [c.id, c]))

  return (Array.isArray(posts) ? posts : []).filter((post) => {
    if (!post) return false
    if (category && category !== 'All' && post.category !== category) return false
    if (bookmarkedOnly && !bookmarkSet.has(post.id)) return false
    if (!q) return true

    const linkedChapter = post.linked_disease_id ? chapterMap.get(post.linked_disease_id) : null
    const haystack = [
      post.title,
      post.content,
      post.category,
      post.author_name,
      linkedChapter?.title_en,
      linkedChapter?.title_bn,
      ...(Array.isArray(post.comments) ? post.comments.map((c) => `${c.content} ${c.author_name}`) : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    return haystack.includes(q)
  })
}

export function clearMemoryVetCircleForTests() {
  memoryPosts = []
  memoryBookmarks.clear()
}
