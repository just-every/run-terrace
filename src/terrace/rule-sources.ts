import {guard,one,sha256,type Context,type Row} from './core'

const datedPack = `FROM tt_rule_packs p LEFT JOIN tt_rule_activations a ON a.pack_id=p.id
 WHERE p.code=? AND p.effective_from<=? ORDER BY p.effective_from DESC,p.version DESC LIMIT 1`

/** Include the jurisdiction revision and dated pack activations, including missing packs. */
export async function ruleSource(c:Context,propertyId:string,on:string){
 const assignment=await one(c,'SELECT state_code,overlays,version FROM tt_property_rules WHERE property_id=?',propertyId)
 const jurisdiction=assignment?{state:assignment.state_code,overlays:JSON.parse(assignment.overlays),version:assignment.version}:null
 const packs: {code:string; id:string|null; version:number|null; activatedAt:string|null}[]=[]
 const fields: Row[]=[]
 for(const code of jurisdiction?[jurisdiction.state,...jurisdiction.overlays]:[]){
  const pack=await one(c,'SELECT p.id,p.version,p.fields,a.activated_at '+datedPack,code,on)
  fields.push(pack ? JSON.parse(pack.fields) : {})
  packs.push({code,id:pack?.id??null,version:pack?.version??null,activatedAt:pack?.activated_at??null})
 }
 const snapshot=JSON.stringify({propertyId,on,jurisdiction,packs})
 return{propertyId,on,jurisdiction,packs,fields,snapshot,revision:await sha256(new TextEncoder().encode(snapshot))}
}

/** Recheck the exact dated sources inside a dependent write, including absent or inactive packs. */
export function ruleSourceGuards(c:Context, source:Awaited<ReturnType<typeof ruleSource>>) {
 return [
  guard(c, '(SELECT version FROM tt_property_rules WHERE property_id=?) IS ?', source.propertyId, source.jurisdiction?.version ?? null),
  ...source.packs.map(pack => guard(c, `(SELECT json_array(p.id,a.activated_at) ${datedPack}) IS ?`,
   pack.code,source.on,pack.id ? JSON.stringify([pack.id,pack.activatedAt]) : null))
 ]
}
