import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function sha512(value:string){const digest=await crypto.subtle.digest("SHA-512",new TextEncoder().encode(value));return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");}
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function readPayload(req:Request){const type=req.headers.get("content-type")||"";if(type.includes("application/json"))return await req.json();const params=new URLSearchParams(await req.text());const raw=params.get("data");if(raw){try{return {data:JSON.parse(raw)};}catch{}}const obj:Record<string,unknown>={};for(const [k,v] of params.entries())obj[k]=v;if(typeof obj.data==="string"){try{obj.data=JSON.parse(obj.data);}catch{}}return obj;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 const master=Deno.env.get("PAYDUNYA_MASTER_KEY")||"",url=Deno.env.get("SUPABASE_URL")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!master||!url||!service)return json({error:"webhook_not_configured"},503);
 try{
  const payload=await readPayload(req),data=payload?.data??payload,hash=String(data?.hash||"");
  if(!hash||!safeEqual(hash.toLowerCase(),(await sha512(master)).toLowerCase()))return json({error:"invalid_signature"},401);
  const token=String(data?.invoice?.token||data?.token||"").trim(),status=String(data?.status||"").toLowerCase(),amount=Number(data?.invoice?.total_amount??data?.total_amount);
  if(!token||!["completed","cancelled","canceled","failed","pending"].includes(status)||!Number.isFinite(amount))return json({error:"invalid_payload"},400);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:sub,error}=await admin.from("business_subscriptions").select("id,status,amount_fcfa,billing_period_months").eq("provider","paydunya_softpay").eq("provider_reference",token).maybeSingle();
  if(error)throw error;if(!sub)return json({received:true,unmatched:true});
  if(Number(sub.amount_fcfa)!==amount)return json({error:"amount_mismatch"},409);
  const now=new Date();
  if(status==="completed"){
   if(sub.status!=="active"){
    const end=new Date(now),day=end.getUTCDate();end.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+Number(sub.billing_period_months||1));end.setUTCDate(Math.min(day,new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate()));
    const {error:updateError}=await admin.from("business_subscriptions").update({status:"active",starts_at:now.toISOString(),ends_at:end.toISOString(),payment_reference:token,updated_at:now.toISOString()}).eq("id",sub.id).eq("status","pending");
    if(updateError)throw updateError;
   }
   const {error:attemptError}=await admin.from("subscription_payment_attempts").update({status:"succeeded",provider_reference:token,metadata:{paydunya_status:"completed"},updated_at:now.toISOString()}).eq("subscription_id",sub.id).eq("provider","paydunya_softpay");
   if(attemptError)throw attemptError;
   return json({received:true,activated:true});
  }
  if(["failed","cancelled","canceled"].includes(status)&&sub.status==="pending"){
   const next=status==="failed"?"failed":"cancelled";
   const {error:updateError}=await admin.from("business_subscriptions").update({status:next,updated_at:now.toISOString()}).eq("id",sub.id).eq("status","pending");
   if(updateError)throw updateError;
   const {error:attemptError}=await admin.from("subscription_payment_attempts").update({status:next,metadata:{paydunya_status:status},updated_at:now.toISOString()}).eq("subscription_id",sub.id).eq("provider","paydunya_softpay");
   if(attemptError)throw attemptError;
   return json({received:true,status:next});
  }
  return json({received:true,status:"pending"});
 }catch(error){console.error("BATIYO PayDunya webhook error",error);return json({error:"webhook_processing_failed"},500);}
});