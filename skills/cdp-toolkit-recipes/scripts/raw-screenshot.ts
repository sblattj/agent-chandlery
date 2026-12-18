// Open <url> in a NEW tab over raw CDP, wait, save a PNG, close the tab. Reads $CDP_BASE (default 127.0.0.1:9222).
// usage: bun raw-screenshot.ts <url> <out.png> [waitMs]
const [url,out,w]=process.argv.slice(2);const base=process.env.CDP_BASE ?? "http://127.0.0.1:9222";
const t=await (await fetch(`${base}/json/new?${url}`,{method:"PUT"})).json();
await Bun.sleep(+(w??9000));
const ws=new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r=>ws.onopen=r);
let id=0;const call=(method:string,params:any={})=>new Promise<any>(res=>{const i=++id;const h=(m:MessageEvent)=>{const d=JSON.parse(String(m.data));if(d.id===i){ws.removeEventListener("message",h);res(d.result)}};ws.addEventListener("message",h);ws.send(JSON.stringify({id:i,method,params}))});
const r=await call("Page.captureScreenshot",{format:"png"});
await Bun.write(out,Buffer.from(r.data,"base64"));
await fetch(`${base}/json/close/${t.id}`);console.log(out);process.exit(0);
