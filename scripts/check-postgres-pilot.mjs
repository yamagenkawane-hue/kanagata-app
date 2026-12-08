import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
import {setTimeout as wait} from "node:timers/promises";
import pg from "pg";
import {localUrls} from "./prepare-local-db.mjs";

// Run against a disposable copy of the empty target, before transferring real data.
const {owner,app}=await localUrls();
const template=new URL(owner);
template.pathname="/kanagata";
const checker=new pg.Client({connectionString:template.href});
await checker.connect();
try{
  if((await checker.query("select exists(select id from auth.users union all select id from public.products) as occupied")).rows[0].occupied)throw Error("実データのコピー前に空のDBで検証してください。");
}finally{await checker.end();}
const admin=new pg.Client({connectionString:owner.href});
await admin.connect();
const dbname="kplan_check_"+randomBytes(8).toString("hex");
let server;
let created=false;
try{
  await admin.query("create database "+dbname+" template kanagata");
  created=true;
  await admin.query("grant connect on database "+dbname+" to kplan_app");
  app.pathname="/"+dbname;
  const port=3187,base="http://127.0.0.1:"+port;
  server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","-p",String(port)],{windowsHide:true,stdio:"ignore",env:{...process.env,DATABASE_URL:app.href,NEXT_PUBLIC_SUPABASE_URL:"",SUPABASE_SECRET_KEY:""}});
  for(let i=0;i<80;i++){
    if(server.exitCode!==null)throw Error("試験用サーバーを起動できません。");
    try{if((await fetch(base+"/login")).ok)break;}catch{}
    await wait(250);
  }
  const password=randomBytes(18).toString("hex");
  async function api(path,body,cookie){
    return fetch(base+path,{method:body?"POST":"GET",headers:{origin:base,"Content-Type":"application/json",...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined});
  }
  assert.equal((await api("/api/business")).status,401);
  assert.equal((await api("/api/auth/users",{initial:true,userId:"pilot_check",password,name:"検証管理者",role:"admin"})).status,200);
  assert.equal((await api("/api/auth/login",{userId:"pilot_check",password:"bad"})).status,401);
  const login=await api("/api/auth/login",{userId:"pilot_check",password});
  assert.equal(login.status,200);
  const cookie=login.headers.get("set-cookie").split(";")[0];
  const read=async()=>{const res=await api("/api/business",undefined,cookie);assert.equal(res.status,200);return (await res.json()).data;};
  let data=await read();
  const save=await api("/api/business",{operation:"master",entity:"product",expected:data.revision,payload:{name:"検証用金型",customer:"試験",dueDate:"2027-01-01",notes:"",archived:false}},cookie);
  assert.equal(save.status,200);
  data=await read();
  assert.equal(data.products.length,1);
  assert.equal((await api("/api/auth/users",{initial:false,userId:"pilot_operator",password,name:"検証担当",role:"operator",expected:data.revision},cookie)).status,200);
  const operator=await api("/api/auth/login",{userId:"pilot_operator",password});
  const limited=operator.headers.get("set-cookie").split(";")[0];
  assert.equal((await api("/api/business",{operation:"seed",expected:data.revision,payload:{}},limited)).status,403);
  assert.equal((await api("/api/auth/logout",{},cookie)).status,200);
  assert.equal((await api("/api/business",undefined,cookie)).status,401);
  console.log("PASS: local auth, roles, read, write, logout; Supabase disabled.");
}finally{
  server?.kill();
  if(created)await admin.query("drop database "+dbname+" with (force)");
  await admin.end();
}
