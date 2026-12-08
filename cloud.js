/* Supabase-backed log store. No local-write fallback. */
(() => {
  const config = window.MILL_CLOUD_CONFIG || {};
  let client, role = null;
  const cache = new Map();
  const validId = id => typeof id === 'string' && /^log_[0-9]+_[a-z0-9]+$/.test(id);
  function db() {
    if (!client) {
      if (!config.url || !config.publishableKey) throw Error('Cloud storage is not configured.');
      if (!/^https:\/\//.test(config.url) || !config.publishableKey.startsWith('sb_publishable_'))
        throw Error('Use the HTTPS project URL and public publishable key only.');
      if (!window.supabase) throw Error('Cloud library could not load. Check your connection.');
      client = window.supabase.createClient(config.url, config.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    return client;
  }
  function result(r) { if (r.error) throw r.error; return r.data; }
  function loggedIn() { if (!role) throw Error('Sign in before accessing logs.'); return db(); }
  function validate(p) {
    if (!p || !validId(p.id) || !['Mill 1','Mill 2','Mill 3','Mill 4','Mill 5'].includes(p.mill)
        || !['22:00 - 06:00','06:00 - 14:00','14:00 - 22:00'].includes(p.period)
        || typeof p.recordedDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.recordedDate)
        || typeof p.supervisor !== 'string' || typeof p.shift !== 'string' || typeof p.createdAt !== 'string'
        || !Number.isFinite(p.totalDowntime) || p.totalDowntime < 0 || !Array.isArray(p.stops)
        || p.stops.some(s => !s || !Number.isFinite(s.dtime) || s.dtime < 0 ||
          ['timeStopped','timeStarted','reason','action'].some(k => typeof s[k] !== 'string')))
      throw Error('Invalid log record.');
    return p;
  }
  function payload(row) {
    const p = validate(row.payload);
    if (p.id !== row.id) throw Error('Mismatched log identifier.');
    const copy = {...p};
    delete copy.deletedAt;
    if (row.deleted_at) copy.deletedAt = row.deleted_at;
    return copy;
  }
  function keyParts(key) {
    const [kind,id] = key.split(':');
    if (!['log','trash'].includes(kind) || !validId(id)) throw Error('Invalid log key.');
    return {kind,id};
  }
  const api = {
    get role() { return role; },
    get configured() { return !!(config.url && config.publishableKey); },
    async signIn(email,password) {
      const c = db();
      const data = result(await c.auth.signInWithPassword({email,password}));
      try {
        const member = result(await c.from('mill_members').select('role').eq('user_id',data.user.id).maybeSingle());
        if (!member || !['operator','admin'].includes(member.role)) throw Error('This account has not been authorized for Mill Log.');
        role = member.role;
        return role;
      } catch (e) { await c.auth.signOut(); role=null; throw e; }
    },
    async signOut() { role = null; cache.clear(); if (client) await client.auth.signOut(); },
    async list(prefix) {
      const c=loggedIn(), trash=prefix==='trash:';
      if (!trash && prefix!=='log:') throw Error('Invalid log prefix.');
      const keys=[];
      for(let start=0;;start+=200) {
        let q=c.from('mill_logs').select('id,payload,deleted_at').order('id').range(start,start+199);
        q=trash?q.not('deleted_at','is',null):q.is('deleted_at',null);
        const rows=result(await q);
        for(const row of rows) { const k=prefix+row.id; cache.set(k,row); keys.push(k); }
        if(rows.length<200) break;
      }
      return {keys};
    },
    async get(key) {
      const c=loggedIn(), {kind,id}=keyParts(key);
      let row=cache.get(key);
      if(!row) {
        let q=c.from('mill_logs').select('id,payload,deleted_at').eq('id',id);
        q=kind==='trash'?q.not('deleted_at','is',null):q.is('deleted_at',null);
        row=result(await q.maybeSingle());
      }
      return row ? {key,value:JSON.stringify(payload(row))} : null;
    },
    async set(key,value) {
      const c=loggedIn(), {kind,id}=keyParts(key), p=validate(JSON.parse(value));
      if(kind!=='log'||id!==p.id) throw Error('Invalid new record.');
      result(await c.from('mill_logs').insert({id,payload:p}));
      cache.clear();
      return {key,value};
    },
    async move(id,toTrash) {
      if(role!=='admin'||!validId(id)) throw Error('Admin access required.');
      let q=loggedIn().from('mill_logs').update({deleted_at:toTrash?new Date().toISOString():null}).eq('id',id);
      q=toTrash?q.is('deleted_at',null):q.not('deleted_at','is',null);
      const rows=result(await q.select('id'));
      if(rows.length!==1) throw Error('Record was not found or has changed.');
      cache.clear();
    },
    async delete(key) {
      const {kind,id}=keyParts(key);
      if(role!=='admin'||kind!=='trash') throw Error('Only admins can purge trash.');
      const rows=result(await loggedIn().from('mill_logs').delete().eq('id',id).not('deleted_at','is',null).select('id'));
      if(rows.length!==1) throw Error('Record was not found or has changed.');
      cache.clear();
      return {key,deleted:true};
    },
    async importLocal() {
      if(role!=='admin') throw Error('Admin access required.');
      const prefix='ghacemMillLog:shared:';
      const records=[];
      let invalid=0;
      for(let i=0;i<localStorage.length;i++) {
        const k=localStorage.key(i);
        if(!k || (!k.startsWith(prefix+'log:')&&!k.startsWith(prefix+'trash:'))) continue;
        try {
          const p=validate(JSON.parse(localStorage.getItem(k)));
          if(!k.endsWith(':'+p.id)) throw Error('ID mismatch');
          const deleted_at=k.startsWith(prefix+'trash:')?(p.deletedAt||new Date().toISOString()):null;
          if(deleted_at && !Number.isFinite(Date.parse(deleted_at))) throw Error('Invalid deletion date');
          const copy={...p};delete copy.deletedAt;
          records.push({id:p.id,payload:copy,deleted_at});
        } catch(e) { invalid++; }
      }
      // Prefer active record if an old device contains both copies. Never overwrite cloud data.
      records.sort((a,b)=>Number(!!a.deleted_at)-Number(!!b.deleted_at));
      const unique=[...new Map(records.slice().reverse().map(r=>[r.id,r])).values()];
      let uploaded=0;
      for(let i=0;i<unique.length;i+=25) {
        const rows=result(await loggedIn().from('mill_logs').upsert(unique.slice(i,i+25),{onConflict:'id',ignoreDuplicates:true}).select('id'));
        uploaded+=rows.length;
      }
      cache.clear();
      return {uploaded,skipped:records.length-uploaded,invalid};
    }
  };
  window.MillCloud=api;
})();
