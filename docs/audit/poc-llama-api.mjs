const m = await import('node-llama-cpp')
console.log('exports=', Object.keys(m).filter(k => /Llama|Context|Chat/.test(k)).join(','))
const LC = m.LlamaContext
console.log('LlamaContext=', typeof LC)
if (LC && LC.prototype) {
  console.log('proto.clearHistory=', typeof LC.prototype.clearHistory)
  console.log('proto.eraseContextTokenRanges=', typeof LC.prototype.eraseContextTokenRanges)
  console.log('proto.getSequence=', typeof LC.prototype.getSequence)
  const names = Object.getOwnPropertyNames(LC.prototype).filter(n => /clear|erase|history|sequence/i.test(n))
  console.log('related=', names.join(','))
}
const Seq = m.LlamaContextSequence
if (Seq && Seq.prototype) {
  console.log('Seq.related=', Object.getOwnPropertyNames(Seq.prototype).filter(n => /clear|erase|history/i.test(n)).join(','))
}
process.exit(0)