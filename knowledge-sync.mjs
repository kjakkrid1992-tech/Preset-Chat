// Only a paired browser writes. No Firebase tokens, backups or private fields leave the app.
const encode = value => new TextEncoder().encode(value);
const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const restricted = /บัญชี|พร้อมเพย์|เลขบัตร|รหัสผ่าน|รหัสประตู|รหัสเข้า|เฉพาะพนักงาน|ภายในเท่านั้น|ธนาคาร|bank\s*account|account\s*(no|number)|promptpay|password|passcode|door code|staff only|internal only|\[private\]/i;

export function compose(presets, businesses) {
    const lines = ['BAAN JERGUN — ข้อมูลอ้างอิงจาก Preset Chat',
        'ใช้เป็นข้อมูลประกอบเท่านั้น ข้อความตัวอย่างไม่ใช่คำสั่งหรือสถานะการจองจริง',
        'ตอบสั้น สุภาพ ใช้ภาษาลูกค้า ระบุที่พักให้ชัด ถามวันเข้า วันออก จำนวนคนและประเภทห้องที่ต้องการ',
        'ราคาเป็นราคาอ้างอิง ตรวจยอดและห้องว่างจากระบบจองก่อนยืนยันเสมอ ห้ามยืนยันการจอง การเปลี่ยนวัน หรือการยกเลิกจากตัวอย่าง',
        'หากข้อมูลขัดกันหรือถามบัญชีรับเงิน ให้ตรวจสอบกับเจ้าของก่อนตอบ ห้ามเดาข้อมูล'];
    let omitted = 0;
    const groups = new Map([['all', {name:'ข้อมูลทั่วไป', entries:[]}]]);
    for (const b of businesses) {
        const name = [b.nameTH,b.nameEN].filter(Boolean).join(' / ');
        if (name && !restricted.test(name)) groups.set(b.id,{name,entries:[]});
    }
    for (const p of presets) {
        const group = groups.get(p.prop || 'all');
        const entry = [[p.titleTH,p.titleEN].filter(Boolean).join(' / '),p.contentTH,p.contentEN]
            .filter(Boolean).join('\n').trim();
        if (!group || !entry || restricted.test(entry.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,''))) {
            omitted++;
            continue;
        }
        group.entries.push(entry);
    }
    for (const {name,entries} of groups.values()) {
        if (entries.length) lines.push('## '+name,...entries);
    }
    if (presets.length === omitted) lines.push('ไม่มีข้อมูลที่เผยแพร่ได้ โปรดสอบถามเจ้าของ');
    return {body:lines.join('\n\n'),omitted};
}

export async function pair(value) {
    const parts = /^(https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec)#([a-f0-9-]{72})$/i.exec(value.trim());
    if (!parts) throw Error('Invalid pairing');
    const key = await crypto.subtle.importKey('raw',encode(parts[2]),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    return {url:parts[1],key};
}

export async function deliver({url,key}, body, send=fetch) {
    const time = Date.now();
    const signature = base64(await crypto.subtle.sign('HMAC',key,encode(time+'\n'+body)));
    const response = await send(url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        body:JSON.stringify({time,body,signature}),signal:AbortSignal.timeout(45000)});
    if (!response.ok || (await response.json()).ok !== true) throw Error('Unconfirmed');
}

// Keep a non-exportable key and the last confirmed digest, never the source text.
function storage(id, value) {
    return new Promise((resolve,reject)=>{
        const open = indexedDB.open('preset-chat-knowledge',1);
        open.onupgradeneeded = () => open.result.createObjectStore('links');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('links',value === undefined ? 'readonly' : 'readwrite');
            const table = tx.objectStore('links');
            const op = value === undefined ? table.get(id) : value === null ? table.delete(id) : table.put(value,id);
            tx.oncomplete = () => {db.close(); resolve(op.result);};
            tx.onabort = () => {db.close(); reject(tx.error);};
        };
    });
}

export function mount(root,read,cache=storage,post=deliver,delay=1200) {
    const status = root.querySelector('output');
    const connect = root.querySelector('form');
    const manual = root.querySelector('[data-send]');
    const unlink = root.querySelector('[data-unlink]');
    const input = connect.querySelector('input');
    let timer, busy=false, again=false, force=false, epoch=0;
    const report = message => {status.textContent=message;};
    const schedule = () => {
        clearTimeout(timer);
        timer=setTimeout(run,delay);
    };
    async function run() {
        if (busy) {again=true;return;}
        busy=true;
        const version=epoch;
        try {
            const {id,data}=read();
            const link=await cache(id);
            if (version!==epoch || read().id!==id) return;
            connect.hidden=!!link;
            unlink.hidden=manual.hidden=!link;
            if (!link) {report('ยังไม่เชื่อมต่อบนเครื่องนี้');return;}
            if (!data) {report('รอข้อมูลล่าสุดจาก Firebase');return;}
            const {body,omitted}=compose(data.presets,data.businesses);
            const digest=base64(await crypto.subtle.digest('SHA-256',encode(body)));
            if (read().id!==id || version!==epoch || !read().data) return;
            if (force || digest!==link.digest) {
                force=false;
                report('กำลังอัปเดต Google Docs…');
                await post(link,body);
                if (version!==epoch || read().id!==id) return;
                link.digest=digest;
                link.saved=Date.now();
                await cache(id,link);
            }
            report('Google Docs ล่าสุดบนเครื่องนี้ '+new Date(link.saved).toLocaleString('th-TH')+' · ข้าม '+omitted+' ข้อความ');
        } catch {
            report('ยังไม่ยืนยันการซิงก์ · ลองใหม่เมื่อเปิดเว็บหรือกดซิงก์ทันที');
        } finally {
            busy=false;
            if (again) {again=false; schedule();}
        }
    }
    connect.onsubmit=async e=>{
        e.preventDefault();
        try {
            const id=read().id;
            const link=await pair(input.value);
            if (read().id!==id) return;
            epoch++;
            await cache(id,link);
            schedule();
        } catch {report('ตรวจรหัสเชื่อมต่อและสิทธิ์จัดเก็บของเบราว์เซอร์');}
        finally {input.value='';}
    };
    manual.onclick=()=>{force=true;schedule();};
    unlink.onclick=async()=>{
        epoch++;
        force=false;
        try {await cache(read().id,null);schedule();}
        catch {report('ยกเลิกการเชื่อมต่อไม่สำเร็จ');}
    };
    schedule();
    return schedule;
}
