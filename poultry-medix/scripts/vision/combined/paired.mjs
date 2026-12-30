// node paired.mjs <signs.json> <photo.json> <both.json>: the three ways on the cases that have a photo, case by case
import fs from 'node:fs'
const [S, P, B] = process.argv.slice(2).map((f) => Object.fromEntries(JSON.parse(fs.readFileSync(f, 'utf8')).map((r) => [r.index, r])))
const sure = (r) => r.dx.filter((d) => d[1] !== 'less_likely')
const first = (r) => r.ok.includes(sure(r)[0]?.[0])
const list = (r) => sure(r).some((d) => r.ok.includes(d[0]))
const likelyRight = (r) => r.dx.some((d) => d[1] === 'likely' && r.ok.includes(d[0]))
const likelyWrong = (r) => r.dx.some((d) => d[1] === 'likely' && !r.ok.includes(d[0]))
const all = Object.keys(B)
const show = (name, ids) => {
  console.log(`${name} (${ids.length})`)
  for (const [n, f] of Object.entries({ 'first right': first, 'in the list': list, 'right and "likely"': likelyRight, 'wrong "likely"': likelyWrong })) {
    const c = (R) => ids.filter((i) => f(R[i])).length
    console.log(`  ${n.padEnd(20)} photo ${c(P)}  signs ${c(S)}  both ${c(B)} | only both ${ids.filter((i) => f(B[i]) && !f(S[i])).join(',') || '-'} | only signs ${ids.filter((i) => f(S[i]) && !f(B[i])).join(',') || '-'}`)
  }
}
show('all', all)
show('photo accepted by the AI check', all.filter((i) => B[i].subject))
show('photo accepted, one of the six diseases', all.filter((i) => B[i].subject && !['ai', 'crd'].includes(B[i].cls)))
console.log('without AI: signs', all.filter((i) => !S[i].ai).join(',') || '-', 'both', all.filter((i) => !B[i].ai).join(',') || '-')
