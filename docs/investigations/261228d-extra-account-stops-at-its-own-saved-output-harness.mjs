import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { spawn, execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto";
const S=import.meta.dirname, BIN="/home/greg/.local/share/claude/versions/2.1.358";
let plan=[],i=0,log=[];
const srv=http.createServer((q,r)=>{let b="";q.on("data",d=>b+=d);q.on("end",()=>{
  if(!q.url.startsWith("/v1/messages")||q.url.includes("count_tokens")){r.writeHead(200,{"content-type":"application/json"});return r.end(q.url.includes("count")?'{"input_tokens":10}':"{}");}
  let j={};try{j=JSON.parse(b)}catch{}
  const main=(j.tools??[]).some(t=>t.name==="Bash");
  log.push({main,tools:(j.tools??[]).map(t=>t.name).slice(0,3),model:j.model,stop:j.stop_sequences});
  let block={type:"text",text:"done"};
  if(main&&i<plan.length)block={type:"tool_use",id:"toolu_"+randomUUID().replaceAll("-",""),...plan[i++]};
  else if(!main)block={type:"text",text:"<block>no</block>"};
  const stop=block.type==="tool_use"?"tool_use":"end_turn";
  const msg={id:"msg_"+randomUUID(),type:"message",role:"assistant",model:j.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:1,output_tokens:1}};
  if(!j.stream){r.writeHead(200,{"content-type":"application/json"});return r.end(JSON.stringify({...msg,content:[block],stop_reason:stop}));}
  r.writeHead(200,{"content-type":"text/event-stream"});const e=(t,o)=>r.write(`event: ${t}\ndata: ${JSON.stringify({type:t,...o})}\n\n`);
  e("message_start",{message:msg});
  if(block.type==="text"){e("content_block_start",{index:0,content_block:{type:"text",text:""}});e("content_block_delta",{index:0,delta:{type:"text_delta",text:block.text}});}
  else{e("content_block_start",{index:0,content_block:{...block,input:{}}});e("content_block_delta",{index:0,delta:{type:"input_json_delta",partial_json:JSON.stringify(block.input)}});}
  e("content_block_stop",{index:0});e("message_delta",{delta:{stop_reason:stop,stop_sequence:null},usage:{output_tokens:1}});e("message_stop",{});r.end();
});});
await new Promise(r=>srv.listen(0,"127.0.0.1",r));const port=srv.address().port;
const LAY={
 plain:h=>{const c=h+"/.claude";fs.mkdirSync(c+"/projects",{recursive:true});return[c,null]},
 linked:h=>{const c=h+"/.claude-extra";fs.mkdirSync(h+"/.claude/projects",{recursive:true});fs.mkdirSync(c);fs.symlinkSync(h+"/.claude/projects",c+"/projects");return[c,c]},
 unshared:h=>{const c=h+"/.claude-extra";fs.mkdirSync(c+"/projects",{recursive:true});fs.mkdirSync(h+"/.claude");return[c,c]},
 neutral:h=>{const c=h+"/.claude-extra";fs.mkdirSync(h+"/claude-history/projects",{recursive:true});fs.mkdirSync(c);fs.mkdirSync(h+"/.claude");for(const d of[c,h+"/.claude"])fs.symlinkSync(h+"/claude-history/projects",d+"/projects");return[c,c]},
 bind:h=>{const c=h+"/.claude-extra";fs.mkdirSync(h+"/.claude/projects",{recursive:true});fs.mkdirSync(c+"/projects",{recursive:true});execFileSync("mount",["--bind",h+"/.claude/projects",c+"/projects"]);return[c,c]},
 neutralmain:h=>{const c=h+"/.claude";fs.mkdirSync(h+"/claude-history/projects",{recursive:true});fs.mkdirSync(c);fs.symlinkSync(h+"/claude-history/projects",c+"/projects");return[c,null]},
};
const only=process.argv[2]?.split(","), modes=(process.argv[3]??"default,auto").split(","), allow=process.argv[4]?JSON.parse(process.argv[4]):null, add=process.argv[5];
for(const lay of only??Object.keys(LAY))for(const mode of modes){
  const h=fs.mkdtempSync(S+"/h-"),work=h+"/work";fs.mkdirSync(work);const[c,env]=LAY[lay](h);
  const id=randomUUID(),slug=work.replace(/[^a-zA-Z0-9]/g,"-"),tr=`${c}/projects/${slug}/${id}/tool-results`;fs.mkdirSync(tr,{recursive:true});const f=tr+"/abc123.txt";fs.writeFileSync(f,"SAVED-OUTPUT line one\nline two\n");
  const st={};if(allow)st.permissions={allow:allow.map(a=>a.replaceAll("$H",h))};if(add)st.permissions={...st.permissions,additionalDirectories:[add.replaceAll("$H",h)]};fs.writeFileSync(c+"/settings.json",JSON.stringify(st));
  fs.writeFileSync(env?c+"/.claude.json":h+"/.claude.json",JSON.stringify({hasCompletedOnboarding:true,projects:{[work]:{hasTrustDialogAccepted:true}}}));
  const cmds=["cat "+f,"sed -n '1,5p' "+f,`sed -n '1,5p' ${f} | cut -c1-200`,`sed 's/line/LINE/g' ${f}`,`sed -n '$p' ${f} | head -5`,`grep -n line ${f}`,`head -c 300 ${f}; echo`,`python3 -c "print(open('${f}').read()[:50])"`];
  plan=[{name:"Read",input:{file_path:f}},...cmds.map(command=>({name:"Bash",input:{command,description:"x"}})),{name:"Bash",input:{command:`sed -i 's/one/ONE/' ${f}`,description:"x"}}];i=0;log=[];
  const p=spawn(BIN,["-p","--session-id",id,"--permission-mode",mode,"--output-format","stream-json","--verbose","--model","claude-opus-5-6","go"],{cwd:work,env:{PATH:"/usr/bin:/bin",HOME:h,TERM:"dumb",ANTHROPIC_API_KEY:"sk-ant-fake",ANTHROPIC_BASE_URL:`http://127.0.0.1:${port}`,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",DISABLE_AUTOUPDATER:"1",...(env?{CLAUDE_CONFIG_DIR:env}:{})},stdio:["ignore","pipe","pipe"]});
  let out="",err="";p.stdout.on("data",d=>out+=d);p.stderr.on("data",d=>err+=d);const t=setTimeout(()=>p.kill(),90000);await new Promise(r=>p.on("close",r));clearTimeout(t);
  const ev=out.split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return{}}});
  const res=ev.flatMap(e=>e.type==="user"&&Array.isArray(e.message?.content)?e.message.content.filter(x=>x.type==="tool_result"):[]);
  const init=ev.find(e=>e.subtype==="init");
  console.log(`\n== ${lay} / ${mode} (ran as ${init?.permissionMode}) side calls ${log.filter(x=>!x.main).length}`);
  if(!res.length)console.log("NO RESULTS",err.slice(0,400),out.slice(-500));
  plan.forEach((x,k)=>{const r=res[k];const text=typeof r?.content==="string"?r.content:JSON.stringify(r?.content);console.log((r?(r.is_error?"STOP ":"ok   "):"none ")+(x.name==="Read"?"Read":x.input.command.replaceAll(f,"F"))+(r?.is_error?"   <- "+text.replaceAll(h,"~").replaceAll(slug,"SLUG").replaceAll(id,"ID").slice(0,330):""));});
}
srv.close();
