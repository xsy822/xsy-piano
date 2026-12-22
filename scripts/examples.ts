import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { convertMidi, readBinary } from '../app/src/music/codec'
import { catalogRow } from './summary'

const folder = 'app/public/library'
const sound = 'app/public/sounds'
mkdirSync(folder, { recursive: true })
mkdirSync(sound, { recursive: true })

const pieces = [
  ['x-a1', '潮生 · 钢琴', '双手'],
  ['x-a2', '潮生 · 练习', '练习'],
  ['x-a3', '潮生', '合奏'],
]

const songs = pieces.map(([id, title, category]) => {
  const bytes = convertMidi(readFileSync(join('examples', title + '.mid')))
  const notes = readBinary(bytes)
  const row = catalogRow(notes, id, title, category)
  writeFileSync(join(folder, id + '.pno'), new Uint8Array(bytes))
  return row
})
writeFileSync(join(folder, 'catalog.json'), JSON.stringify({ version: 2, songs }))

// Empty sample lists select the built-in Web Audio instrument. Imported
// scores preserve their MIDI program numbers, including percussion on 0.
const groups = [
  '钢琴',
  '钟琴',
  '风琴',
  '吉他',
  '贝司',
  '弦乐',
  '合奏',
  '铜管',
  '簧管',
  '木管',
  '主音',
  '铺底',
  '效果',
  '民族乐器',
  '打击乐',
]
const banks = [
  '打击声部',
  ...groups.flatMap((name) => Array.from({ length: 8 }, (_, i) => name + ' ' + (i + 1))),
].map((label, id) => ({ id, label, keys: [] }))
writeFileSync(join(sound, 'banks.json'), JSON.stringify(banks))
console.log('已生成《潮生》演示乐谱，包含练习、钢琴和合奏三个版本。')
