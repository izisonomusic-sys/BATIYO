import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const plans:Record<string,{months:number;amount:number;label:string}>={"1-mois":{months:1,amount:3500,label:"BATIYO Pro - 1 mois"},"2-mois":{months:2,amount:7000,label:"BATIYO Pro - 2 mois"},"6-mois":{months:6,amount:21000,label:"BATIYO Pro - 6 mois"},"12-mois":{months:12,amount:40000,label:"BATIYO Pro - 1 an"}};
const prefixes:Record<string,string>={TG:"+228",BJ:"+229",CI:"+225",SN:"+221",BF:"+226",ML:"+223"};
const endpoints:Record<string,{country:string;path:string;fields:string[]}> = {
"t-money-togo":{country:"TG",path:"t-money-togo",fields:["name_t_money","email_t_money","phone_t_money"]},
"moov-togo":{country:"TG",path:"moov-togo",fields:["moov_togo_customer_fullname","moov_togo_email","moov_togo_phone_number"]},
"moov-benin":{country:"BJ",path:"moov-benin",fields:["moov_benin_customer_fullname","moov_benin_email","moov_benin_phone_number"]},
"mtn-benin":{country:"BJ",path:"mtn-benin",fields:["mtn_benin_customer_fullname","mtn_benin_email","mtn_benin_phone_number"]},
"celtiis-cash":{country:"BJ",path:"celtiis-cash",fields:["celtiis_cash_customer_fullname","celtiis_cash_customer_email","celtiis_cash_phone_number"]},
"mtn-ci":{country:"CI",path:"mtn-ci",fields:["mtn_ci_customer_fullname","mtn_ci_email","mtn_ci_phone_number"]},
"moov-ci":{country:"CI",path:"moov-ci",fields:["moov_ci_customer_fullname","moov_ci_email","moov_ci_phone_number"]},
"wave-ci":{country:"CI",path:"wave-ci",fields:["wave_ci_fullName","wave_ci_email","wave_ci_phone"]},
"orange-money-ci":{country:"CI",path:"orange-money-ci",fields:["orange_money_ci_customer_fullname","orange_money_ci_email","orange_money_ci_phone_number"]},
"djamo-ci":{country:"CI",path:"djamo",fields:["djamo_fullName","djamo_email","djamo_phone"]},
"free-money-senegal":{country:"SN",path:"free-money-senegal",fields:["customer_name","customer_email","phone_number"]},
"expresso-senegal":{country:"SN",path:"expresso-senegal",fields:["expresso_sn_fullName","expresso_sn_email","expresso_sn_phone"]},
"wave-senegal":{country:"SN",path:"wave-senegal",fields:["wave_senegal_fullName","wave_senegal_email","wave_senegal_phone"]},
"new-orange-money-senegal":{country:"SN",path:"new-orange-money-senegal",fields:["customer_name","customer_email","phone_number"]},
"djamo-sn":{country:"SN",path:"djamo",fields:["djamo_fullName","djamo_email","djamo_phone"]},
"orange-money-burkina":{country:"BF",path:"orange-money-burkina",fields:["name_bf","email_bf","phone_bf"]},
"moov-burkina":{country:"BF",path:"moov-burkina",fields:["moov_burkina_faso_fullName","moov_burkina_faso_email","moov_burkina_faso_phone_number"]},
"orange-money-mali":{country:"ML",path:"orange-money-mali",fields:["orange_money_mali_customer_fullname","orange_money_mali_email","orange_money_mali_phone_number"]},
"moov-mali":{country:"ML",path:"moov-mali",fields:["moov_ml_customer_fullname","moov_ml_email","moov_ml_phone_number"]}
};
const read=(n:string)=>{try{return JSON.parse(Deno.env.get(n)||"{}")?.default||""}catch{return ""}};
async function callApi(path:string,body:unknown,k:{master:string;privateKey:string;token:string}){
 const r=await fetch("https://app.paydunya.com/api/v1/"+path,{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","PAYDUNYA-MASTER-KEY":k.master,"PAYDUNYA-PRIVATE-KEY":k.privateKey,"PAYDUNYA-TOKEN":k.token},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 return {r,data:await r.json().catch(()=>({}))};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 const auth=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||read("SUPABASE_PUBLISHABLE_KEYS"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||read("SUPABASE_SECRET_KEYS");
 if(!auth.startsWith("Bearer ")||!url||!anon||!service)return json({error:"authentication_required"},401);
 const keys={master:Deno.env.get("PAYDUNYA_MASTER_KEY")||"",privateKey:Deno.env.get("PAYDUNYA_PRIVATE_KEY")||"",token:Deno.env.get("PAYDUNYA_TOKEN")||""};
 if(!keys.master||!keys.privateKey||!keys.token)return json({error:"paydunya_secrets_missing",message:"Ajoutez PAYDUNYA_MASTER_KEY, PAYDUNYA_PRIVATE_KEY et PAYDUNYA_TOKEN dans les secrets Supabase."},503);
 let db:any=null,subscriptionId:string|null=null,attemptId:string|null=null;
 try{
  const user=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData}=await user.auth.getUser();if(!authData.user)return json({error:"invalid_session"},401);
  const b=await req.json(),planId=String(b.plan_id||""),country=String(b.country_code||"").toUpperCase(),operator=String(b.operator||"");
  const plan=plans[planId],op=endpoints[operator],name=String(b.customer_name||"").trim(),email=String(b.email||authData.user.email||"").trim(),phone=String(b.phone||"").replace(/[\s().-]/g,"").replace(/^00/,"+"),otp=String(b.otp||"").trim(),address=String(b.address||"").trim();
  if(!plan)return json({error:"invalid_plan"},400);
  if(!op||op.country!==country||!prefixes[country])return json({error:"unsupported_country_or_operator"},400);
  if(name.length<2||!/^\+[1-9]\d{7,14}$/.test(phone)||!phone.startsWith(prefixes[country])||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"invalid_customer_details"},400);
  if(["orange-money-ci","orange-money-burkina"].includes(operator)&&!/^\d{4,8}$/.test(otp))return json({error:"otp_required",message:"Le code de paiement de cet opérateur est obligatoire."},400);
  db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:pe}=await db.from("profiles").select("business_id").eq("id",authData.user.id).maybeSingle();if(pe)throw pe;if(!profile?.business_id)return json({error:"business_not_found"},404);
  const {data:pending,error:pendingError}=await db.from("business_subscriptions").select("id,status,provider").eq("business_id",profile.business_id).eq("status","pending").gte("created_at",new Date(Date.now()-15*60*1000).toISOString()).order("created_at",{ascending:false}).limit(1);if(pendingError)throw pendingError;
  if(pending?.length)return json({success:true,subscription_id:pending[0].id,status:"pending",provider:pending[0].provider,existing:true,message:"Un paiement est déjà en cours. Attendez sa confirmation."});
  const meta={country_code:country,operator,phone,customer_name:name,customer_email:email,address};
  const {data:sub,error:se}=await db.from("business_subscriptions").insert({business_id:profile.business_id,plan_id:planId,status:"pending",billing_period_months:plan.months,amount_fcfa:plan.amount,provider:"paydunya_softpay",metadata:meta}).select("id").single();if(se)throw se;subscriptionId=sub.id;
  const {data:attempt,error:ae}=await db.from("subscription_payment_attempts").insert({subscription_id:sub.id,idempotency_key:"batiyo-"+sub.id,provider:"paydunya_softpay",status:"initializing",country_code:country,operator_code:operator,amount_fcfa:plan.amount}).select("id").single();if(ae)throw ae;attemptId=attempt.id;
  const callback=url.replace(/\/+$/,"")+"/functions/v1/paydunya-webhook";
  const invoice={invoice:{items:{item_0:{name:plan.label,quantity:1,unit_price:String(plan.amount),total_price:String(plan.amount)}},total_amount:plan.amount,description:plan.label+" BATIYO"},store:{name:"BATIYO",website_url:"https://batiyo.onrender.com"},custom_data:{subscription_id:sub.id,business_id:profile.business_id,plan_id:planId},actions:{callback_url:callback,return_url:"https://batiyo.onrender.com/#/pricing",cancel_url:"https://batiyo.onrender.com/#/pricing"}};
  const created=await callApi("checkout-invoice/create",invoice,keys),token=String(created.data?.token||"");
  if(!created.r.ok||String(created.data?.response_code||"")!=="00"||!token)throw new Error("PayDunya invoice creation rejected: "+String(created.data?.response_text||created.r.status));
  await db.from("business_subscriptions").update({provider_reference:token,metadata:{...meta,paydunya_mode:"live"}}).eq("id",sub.id);
  const [f1,f2,f3]=op.fields;
  const payload:Record<string,string>={[f1]:name,[f2]:email,[f3]:phone,payment_token:token};
  if(operator==="mtn-benin")payload.mtn_benin_wallet_provider="MTNBENIN";
  if(operator==="moov-burkina"){payload.moov_burkina_faso_payment_token=token;delete payload.payment_token;}
  if(operator==="mtn-ci")payload.mtn_ci_wallet_provider="MTNCI";
  if(operator==="djamo-ci"||operator==="djamo-sn"){payload.code_country=country.toLowerCase();payload.djamo_payment_token=token;delete payload.payment_token;}
  if(operator==="wave-ci"){payload.wave_ci_payment_token=token;delete payload.payment_token;}
  if(operator==="wave-senegal"){payload.wave_senegal_payment_token=token;delete payload.payment_token;}
  if(operator==="new-orange-money-senegal"){payload.invoice_token=token;delete payload.payment_token;}
  if(operator==="moov-togo"){payload.moov_togo_customer_address=address||"Togo";}
  if(operator==="orange-money-ci"){payload.orange_money_ci_otp=otp;}
  if(operator==="orange-money-burkina"){payload.otp_code=otp;}
  if(operator==="orange-money-mali"){payload.orange_money_mali_customer_address=address||"Mali";}
  if(operator==="moov-mali"){payload.moov_ml_customer_address=address||"Mali";}
  const paid=await callApi("softpay/"+op.path,payload,keys);
  if(!paid.r.ok||paid.data?.success!==true){
   await db.from("subscription_payment_attempts").update({status:"failed",provider_reference:token,metadata:{stage:"softpay",http_status:paid.r.status,message:paid.data?.message||null},updated_at:new Date().toISOString()}).eq("id",attempt.id);
   await db.from("business_subscriptions").update({status:"failed",metadata:{...meta,paydunya_error:"softpay_rejected"}}).eq("id",sub.id).eq("status","pending");
   return json({error:"paydunya_softpay_rejected",message:String(paid.data?.message||"PayDunya SoftPay a refusé la demande.")},502);
  }
  const actionUrl=String(paid.data?.url||paid.data?.other_url?.om_url||"");
  await db.from("subscription_payment_attempts").update({status:"pending",provider_reference:token,metadata:{operator,message:paid.data?.message||null,action_url:actionUrl||null},updated_at:new Date().toISOString()}).eq("id",attempt.id);
  await db.from("business_subscriptions").update({metadata:{...meta,paydunya_status:"pending"}}).eq("id",sub.id);
  return json({success:true,subscription_id:sub.id,status:"pending",provider:"paydunya_softpay",action_url:actionUrl||null,message:paid.data?.message||"Demande envoyée. Validez sur votre téléphone puis revenez sur BATIYO.",fallback:false});
 }catch(error){
  console.error("BATIYO PayDunya SoftPay error",error);
  if(db&&subscriptionId){const now=new Date().toISOString();if(attemptId)await db.from("subscription_payment_attempts").update({status:"failed",updated_at:now}).eq("id",attemptId);await db.from("business_subscriptions").update({status:"failed",updated_at:now}).eq("id",subscriptionId).eq("status","pending");}
  return json({error:"payment_initialization_failed",message:"Impossible d'initialiser le paiement. Vérifiez la configuration PayDunya puis réessayez."},500);
 }
});