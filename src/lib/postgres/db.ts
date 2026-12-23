import {Pool, type PoolClient} from "pg";

let pool:Pool|undefined;
export function database() {
  if (!process.env.DATABASE_URL) throw new Error("PostgreSQLの接続先が未設定です。");
  return pool??=new Pool({connectionString:process.env.DATABASE_URL,max:6,connectionTimeoutMillis:5000,idleTimeoutMillis:30000});
}
export async function transaction<T>(work:(client:PoolClient)=>Promise<T>) {
  const client=await database().connect();
  try {
    await client.query("BEGIN");
    const result=await work(client);
    await client.query("COMMIT");
    return result;
  } catch(error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {client.release();}
}

const commands={
  save_maintenance:{sql:"select public.save_maintenance(null,$1,$2,$3,$4) as value",keys:["actor_id","payload","changes","expected"]},
  read_planning:{sql:"select public.read_planning() as value",keys:[]},
  commit_plan:{sql:"select public.commit_plan($1,$2,$3) as value",keys:["payload","expected","accept_overlap"]},
  resolve_machine_overlap:{sql:"select public.resolve_machine_overlap($1,$2) as value",keys:["payload","expected"]},
  manage_entity:{sql:"select public.manage_entity($1,$2,$3) as value",keys:["entity","payload","expected"]},
  save_actual:{sql:"select public.save_actual($1,$2,$3) as value",keys:["payload","expected","remove_log"]},
  seed_test_data:{sql:"select public.seed_test_data($1) as value",keys:["expected"]},
};
export function planningClient(userId:string) {
  return {async rpc(name:string,args:Record<string,unknown>={}) {
    if (!Object.hasOwn(commands,name)) throw new Error("不明な操作です。");
    const command=commands[name as keyof typeof commands];
    try {
      const data=await transaction(async client=>{
        await client.query("select set_config('request.jwt.claim.sub',$1,true)",[userId]);
        return (await client.query(command.sql,command.keys.map(key=>key==="changes"?JSON.stringify(args[key]):args[key]))).rows[0].value;
      });
      return {data,error:null};
    } catch(cause) {
      const e=cause as {code?:string;message?:string};
      return {data:null,error:{code:e.code??"",message:["P0001","PT409","40001","42501"].includes(e.code??"")?e.message??"処理に失敗しました":"DBの処理に失敗しました。接続と登録内容を確認してください。"}};
    }
  }};
}
