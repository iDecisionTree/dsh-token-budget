import {bootFixture} from './harness.mjs'
import assert from 'node:assert/strict'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
let i=0
const calls=[]
const reply=text=>({type:'text',text})
const tool=(name,data)=>({type:'tool-call',name,id:'tool_'+(++i),arguments:JSON.stringify(data)})
const queue=[
  tool('write_note',{action:'create',title:'constraint',content:'Use protocol CELADON-28',priority:'high'}),
  tool('budget_status',{}),
  tool('new_context',{handoff:{progress:'Finished analysis',next_step:'Check the constraint'}}),
  tool('search_history',{query:'CELADON-28',type:'note'}),
  tool('read_notes',{}),
  reply('DONE'),
]
class LocalAdapter extends LlmAdapter {
  async resolveModel(provider,id){return {provider,id,name:id,context:{contextWindow:1048576},defaultMaxTokens:4096}}
  async *stream(options){
    calls.push(options)
    const block=options.purpose==='compaction'?reply('Synthetic summary'):queue.shift()
    if(!block)throw Error('Unexpected model call')
    yield {type:'block-start',index:0,blockType:block.type}
    if(block.type==='text')yield {type:'text-delta',index:0,text:block.text}
    else yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:block.arguments}
    yield {type:'block-end',index:0,block}
    yield {type:'usage',usage:{inputTokens:12000,outputTokens:45,cacheReadTokens:3000}}
    yield {type:'finish',reason:{kind:block.type==='text'?'stop':'tool-calls'}}
  }
}
const prompt=text=>createUserMessage({content:[reply(text)],source:{kind:'user'}})
const {ctx,start}=await bootFixture()
let handle
try{
  ctx.llm.registerAdapter(['tb-fixture'],new LocalAdapter())
  assert.equal(ctx.tokenBudget.settings().growth,384)
  handle=await start('standard')
  assert.equal(ctx.tools.get('new_context',handle.agent),undefined)
  assert.ok(ctx.commands.view(handle.agent).get('compact'))
  await handle.dispose()
  handle=await start()
  const agent=handle.agent
  for(const n of ['budget_status','read_history','search_history','new_context','write_note','read_notes'])
    assert.ok(ctx.tools.get(n,agent),n)
  console.log('Both presets loaded. Standard remains isolated.')
  const send=async(a,q)=>{
    a.followup(prompt(q))
    await a.whenIdle()
    const events=await a.session.readEvents()
    const errors=events.filter(e=>e.type==='tool/result'&&e.data.message.isError)
    const done=events.findLast(e=>e.type==='turn/end')
    if(errors.length||done?.data.reason.kind!=='completed')
      console.log('terminal',JSON.stringify(done?.data).slice(0,800),errors.slice(0,3).map(e=>e.data.message.content[0].text.slice(0,500)))
    assert.equal(errors.length,0)
    assert.equal(done?.data.reason.kind,'completed')
    return events
  }
  const log=await send(agent,'Inspect the synthetic project. Remember protocol CELADON-28.')
  assert.equal(queue.length,0)
  assert.ok(calls[3].messages.some(m=>JSON.stringify(m.content).includes('<tb-window')))
  assert.equal(calls.length,6)
  assert.equal(log.filter(e=>e.type==='compaction/end').length,1)
  assert.ok(log.filter(e=>e.type==='tool/result').every(e=>e.data.message.content[0].text.startsWith('[ref:')))
  console.log('Six-step turn, note, references, local handoff and search passed.')
  const sid=agent.session.id
  await handle.dispose()
  handle=await start('token-budget','tb-fixture',sid)
  const resumed=handle.agent
  const history=ctx.tokenBudget.history(resumed.session)
  await history.sync(resumed.session)
  assert.equal(history.win,2)
  assert.equal(history.notes()[0].title,'constraint')
  const command=line=>ctx.commands.execute(resumed,line,[],AbortSignal.timeout(12000))
  queue.push(reply('payload '.repeat(450)))
  await send(resumed,'Create enough ordinary history for idle maintenance')
  const local=await command('/new-context')
  assert.equal(local.result.kind,'success',JSON.stringify(local))
  assert.equal(history.win,3)
  queue.push(reply('second '.repeat(420)))
  await send(resumed,'Check native compression')
  const native=await command('/compact')
  assert.equal(native.result.kind,'success',JSON.stringify(native))
  assert.equal(calls.at(-1).purpose,'compaction')
  console.log('Resume, idle /new-context and native /compact passed.')
}finally{
  await handle?.dispose()
  await ctx.fiber.dispose()
}
