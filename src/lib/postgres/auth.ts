import {randomBytes, createHash} from "node:crypto";
import {cookies} from "next/headers";
import bcrypt from "bcryptjs";
import {database,transaction} from "./db";
import type {loginUserSchema} from "@/domain/login-user";
import {loginEmail} from "@/domain/login-user";
import type {z} from "zod";

const cookieName="kanagata_session";
const lifetime=12*60*60;
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");
const dummyHash="$2a$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WJ8G0jF4q6fI5iVGQ73Va";
export async function localMember(){
  const token=(await cookies()).get(cookieName)?.value;
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const result=await database().query<{user_id:string;display_name:string;role:"admin"|"operator"}>(
    `select p.user_id,p.display_name,p.role from auth.app_sessions s join auth.app_members p on p.user_id=s.user_id
    join auth.users u on u.id=p.user_id where s.token_hash=$1 and s.expires_at>now() and p.is_active
    and (u.banned_until is null or u.banned_until<=now())`,[digest(token)]);
  return result.rows[0]??null;
}
export async function localLogin(email:string,password:string,secure:boolean) {
  const result=await database().query("select u.id,u.encrypted_password from auth.users u join auth.app_members p on p.user_id=u.id where lower(u.email)=lower($1) and p.is_active and (u.banned_until is null or u.banned_until<=now())",[email]);
  const user=result.rows[0];
  const matches=await bcrypt.compare(password,user?.encrypted_password??dummyHash);
  if(!user||!matches)return false;
  const token=randomBytes(32).toString("hex");
  await transaction(async client=>{
    await client.query("delete from auth.app_sessions where expires_at<=now()");
    await client.query("insert into auth.app_sessions(token_hash,user_id,expires_at) values($1,$2,now()+interval '12 hours')",[digest(token),user.id]);
  });
  (await cookies()).set(cookieName,token,{httpOnly:true,sameSite:"lax",secure,path:"/",maxAge:lifetime});
  return true;
}
export async function localLogout(){
  const jar=await cookies();
  const token=jar.get(cookieName)?.value;
  if(token)await database().query("delete from auth.app_sessions where token_hash=$1",[digest(token)]);
  jar.delete(cookieName);
}
export async function hasLocalUsers(){
  return Boolean((await database().query("select exists(select 1 from auth.app_members) as present")).rows[0].present);
}
export async function registerLocalUser(input:z.infer<typeof loginUserSchema>,actor:string|null){
  if(bcrypt.truncates(input.password)) throw new Error("パスワードはUTF-8で72バイト以内にしてください。");
  const hash=await bcrypt.hash(input.password,12);
  await transaction(async client=>{
    const user=await client.query("insert into auth.users(email,encrypted_password) values($1,$2) returning id",[loginEmail(input.userId),hash]);
    await client.query("select public.register_login_profile($1,$2,$3,$4,$5)",[user.rows[0].id,actor,input.name,input.role,input.expected??null]);
  });
}
