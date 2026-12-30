// node score.mjs name=file[,file] ...
import fs from 'node:fs'
for (const arg of process.argv.slice(2)) {
  const [name, files] = arg.split('=')
  const R = files.split(',').flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
  const s = (r) => { const sure = r.dx.filter((d) => d[1] !== 'less_likely'); const hit = (l) => l.some((d) => r.ok.includes(d[0])); return { first: hit(sure.slice(0, 1)), any: hit(sure), wrongLikely: r.dx.some((d) => d[1] === 'likely' && !r.ok.includes(d[0])), none: !sure.length } }
  const row = (L) => { const S = L.map(s); const p = (k) => `${S.filter((x) => x[k]).length}/${L.length}`; return `first right ${p('first')} | in list ${p('any')} | wrong "likely" ${p('wrongLikely')} | names nothing ${p('none')}` }
  console.log(`${name}: ${row(R)} | without AI ${R.filter((r) => !r.ai).length}`)
  for (const c of [...new Set(R.map((r) => r.cls))]) console.log('   ', c.padEnd(7), row(R.filter((r) => r.cls === c)))
}
