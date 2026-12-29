const storageKeys = {
  diagnosis: 'poultry-history-diagnoses',
  chat: 'poultry-history-chats',
  appointment: 'poultry-telemedicine-appointments',
}

const unifiedLogKey = 'poultryMedixLogs'

export function readUnifiedLogs() {
  const existingLogs = JSON.parse(localStorage.getItem(unifiedLogKey) || '[]')
  if (!Array.isArray(existingLogs)) throw new Error('Saved unified clinical logs are invalid.')
  return existingLogs
}

export function saveUnifiedLog(type, payload, id = Date.now()) {
  const existingLogs = JSON.parse(localStorage.getItem('poultryMedixLogs') || '[]')
  if (!Array.isArray(existingLogs)) throw new Error('Saved unified clinical logs are invalid.')
  const newEntry = {
    id,
    date: new Date().toLocaleString(),
    type,
    payload,
  }
  localStorage.setItem(unifiedLogKey, JSON.stringify([newEntry, ...existingLogs].slice(0, 100)))
  return newEntry
}

export function saveLocalPrescriptionAttachment(file, id) {
  if (!globalThis.indexedDB) return Promise.reject(new Error('Local attachment storage is unavailable in this browser.'))
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('poultrymedix-clinical-attachments', 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('prescriptions')) request.result.createObjectStore('prescriptions')
    }
    request.onerror = () => reject(request.error || new Error('Could not open local clinical attachment storage.'))
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('prescriptions', 'readwrite')
      transaction.objectStore('prescriptions').put(file, id)
      transaction.oncomplete = () => {
        database.close()
        resolve(`indexeddb://prescriptions/${id}`)
      }
      transaction.onerror = () => {
        database.close()
        reject(transaction.error || new Error('Could not save the prescription image locally.'))
      }
    }
  })
}

export function readHistory(type) {
  const key = storageKeys[type]
  if (!key) throw new Error(`Unknown history type: ${type}`)
  const raw = localStorage.getItem(key)
  if (!raw) return []
  const records = JSON.parse(raw)
  if (!Array.isArray(records)) throw new Error(`Saved ${type} history is invalid.`)
  return records
}

export function saveHistoryEntry(type, record) {
  const records = readHistory(type)
  const existingIndex = records.findIndex((item) => item.id === record.id)
  const updated = existingIndex === -1
    ? [record, ...records]
    : records.map((item, index) => index === existingIndex ? record : item)
  localStorage.setItem(storageKeys[type], JSON.stringify(updated.slice(0, 100)))
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('poultrymedix-clinical-logs-updated', { detail: record }))
  }
}

/** Every other copy of a check or scan on this device: the older lists, the unified log and its photo. */
export function removeDeviceCopies(id, { type = '', at = '' } = {}) {
  const drop = (key, matches) => {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]')
      if (!Array.isArray(list)) return []
      const gone = list.filter(matches)
      if (gone.length) localStorage.setItem(key, JSON.stringify(list.filter((item) => !matches(item))))
      return gone
    } catch {
      return []
    }
  }
  const same = (item) => String(item?.id) === String(id)
  drop(storageKeys.diagnosis, same)
  drop('poultry-telemedicine-prescriptions', same)
  // Checks saved before 2026-12-29 carry the moment they were written instead of the record's id.
  const near = (item) => type === 'diagnosis' && item?.type === 'SMART_DIAGNOSIS' && typeof item.id === 'number' && Math.abs(item.id - Date.parse(at)) < 180_000
  const photos = drop(unifiedLogKey, (item) => same(item) || near(item)).map((item) => String(item.payload?.imageUrl || '')).filter(Boolean)
  if (globalThis.indexedDB && photos.some((p) => p.startsWith('indexeddb://prescriptions/'))) {
    const request = indexedDB.open('poultrymedix-clinical-attachments', 1)
    request.onsuccess = () => {
      const database = request.result
      if (database.objectStoreNames.contains('prescriptions')) database.transaction('prescriptions', 'readwrite').objectStore('prescriptions').delete(String(id))
      database.close()
    }
  }
  return photos.filter((p) => !p.includes('://'))
}

export function readPrescriptionHistory() {
  const raw = localStorage.getItem('poultry-telemedicine-prescriptions')
  if (!raw) return []
  const records = JSON.parse(raw)
  if (!Array.isArray(records)) throw new Error('Saved prescription history is invalid.')
  return records
}
