(() => {
  'use strict';
  const cfg=window.HANDOVER_CONFIG||{};
  let client=null,member=null;
  const columns='id,category,payload,created_at,updated_at,deleted_at,revision';
  const unwrap=r=>{if(r.error)throw r.error;return r.data};
  const configured=()=>typeof cfg.url==='string'&&/^https:\/\/[a-z0-9.-]+\/?$/.test(cfg.url)&&typeof cfg.publishableKey==='string'&&cfg.publishableKey.startsWith('sb_publishable_');
  function db(){
    if(!configured())throw Error('Cloud storage is not configured.');
    if(!window.supabase)throw Error('Cloud library unavailable. Check your connection.');
    return client||(client=window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}}));
  }
  function active(){if(!member)throw Error('Sign in first.');return db()}
  function record(row){return {...row.payload,id:row.id,category:row.category,createdAt:row.created_at,updatedAt:row.updated_at,deletedAt:row.deleted_at,revision:row.revision}}
  function payload(s){const {revision,deletedAt,createdAt,updatedAt,...p}=s;return p}
  function onlyOne(rows){if(rows.length!==1)throw Error('The record changed or is no longer accessible. Refresh and reopen it.');return record(rows[0])}
  window.HandoverCloud={
    get configured(){return configured()},
    get member(){return member},
    async signIn(email,password){
      const c=db();const {user}=unwrap(await c.auth.signInWithPassword({email,password}));
      try{
        const m=unwrap(await c.from('handover_members').select('role,sections,active').eq('user_id',user.id).maybeSingle());
        if(!m?.active||!(m.role==='admin'||m.sections.length))throw Error('Account is not authorized for Equipment Handover.');
        member={...m,email:user.email};return member;
      }catch(e){member=null;await c.auth.signOut();throw e}
    },
    async signOut(){member=null;if(client)await client.auth.signOut({scope:'local'})},
    async list(){
      const c=active(),out=[];
      for(let start=0;;start+=100){
        const rows=unwrap(await c.from('equipment_handovers').select(columns).order('id').range(start,start+99));
        out.push(...rows.map(record));if(rows.length<100)return out;
      }
    },
    async save(s){
      const c=active(),p=payload(s);
      if(s.revision!=null){
        return onlyOne(unwrap(await c.from('equipment_handovers').update({payload:p}).eq('id',s.id).eq('revision',s.revision).is('deleted_at',null).select(columns)));
      }
      return onlyOne(unwrap(await c.from('equipment_handovers').insert({id:s.id,category:s.category,payload:p}).select(columns)));
    },
    async move(s,deleted){
      if(member?.role!=='admin')throw Error('Administrator required.');
      return onlyOne(unwrap(await active().from('equipment_handovers').update({deleted_at:deleted?new Date().toISOString():null}).eq('id',s.id).eq('revision',s.revision).select(columns)));
    },
    async purge(s){
      if(member?.role!=='admin')throw Error('Administrator required.');
      onlyOne(unwrap(await active().from('equipment_handovers').delete().eq('id',s.id).eq('revision',s.revision).not('deleted_at','is',null).select(columns)));
    },
    async importLocal(records){
      if(member?.role!=='admin')throw Error('Administrator required.');
      let uploaded=0,skipped=0;
      for(const s of records){
        if(!s||!['milling','packing'].includes(s.category)||!s.id||!Array.isArray(s.items))throw Error('Invalid device record; earlier records may have uploaded. Retrying skips duplicate IDs.');
        const rows=unwrap(await active().from('equipment_handovers').upsert({id:s.id,category:s.category,payload:payload(s),deleted_at:s.deletedAt||null},{onConflict:'id',ignoreDuplicates:true}).select('id'));
        uploaded+=rows.length;skipped+=1-rows.length;
      }
      return {uploaded,skipped};
    }
  };
})();
