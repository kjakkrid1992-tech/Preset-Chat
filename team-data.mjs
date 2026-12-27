const PRESET_FIELDS = ['titleTH', 'titleEN', 'contentTH', 'contentEN', 'prop'];
const BUSINESS_FIELDS = ['nameTH', 'nameEN', 'color', 'slipType', 'units', 'slipTemplateTH', 'slipTemplateEN'];
const COLLECTION_FIELDS = { presets: PRESET_FIELDS, businesses: BUSINESS_FIELDS };
const BACKUP_FORMAT = 'preset-chat';
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const COLORS = ['blue', 'green', 'orange', 'purple', 'red', 'teal', 'pink', 'amber'];
const SLIP_TYPES = ['none', 'stay', 'travel'];

export class EditConflict extends Error {}

export function safeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, char =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function orderOf(record) {
    return Number.isFinite(record.order) ? record.order : 0;
}

export function ordered(records) {
    return [...records].sort((a, b) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id, 'en'));
}

// Only the visible slots participate in the move. Firestore stores one shared order.
export function reorderVisible(records, visibleIds, sourceId, targetId) {
    const visible = new Set(visibleIds);
    const rows = records.filter(row => visible.has(row.id));
    const from = visibleIds.indexOf(sourceId);
    const to = visibleIds.indexOf(targetId);
    if (from < 0 || to < 0 || rows.length !== visibleIds.length ||
        rows.some((row, i) => row.id !== visibleIds[i])) throw new EditConflict();
    if (from === to) return records;
    const [moved] = rows.splice(from, 1);
    rows.splice(to, 0, moved);
    let next = 0;
    return records.map((row, order) => {
        const item = visible.has(row.id) ? rows[next++] : row;
        return item.order === order ? item : { ...item, order };
    });
}

export function appendOrder(records) {
    return records.reduce((max, record) => Math.max(max, orderOf(record)), -1) + 1;
}

function pick(record, fields) {
    return Object.fromEntries(fields.filter(key => record[key] !== undefined).map(key => [key, record[key]]));
}

function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    }
    return value;
}

function equal(a, b) {
    return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

export function compareEdit(collection, original, saved) {
    const fields = COLLECTION_FIELDS[collection];
    if (!saved || !equal(pick(original, fields), pick(saved, fields))) throw new EditConflict();
}

export function makeBackup(presets, businesses, exportedAt = new Date().toISOString()) {
    return {
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt,
        presets: ordered(presets).map(record => pick(record, ['id', 'order', ...PRESET_FIELDS])),
        businesses: ordered(businesses).map(record => ({
            ...pick(record, ['id', 'order', ...BUSINESS_FIELDS.filter(key => key !== 'units')]),
            units: Array.isArray(record.units) ? record.units.map(unit => pick(unit, ['code', 'nameTH', 'nameEN'])) : []
        }))
    };
}

function text(value, max, required = false) {
    if (value === undefined && !required) return '';
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
        throw new TypeError('Invalid text');
    }
    return value;
}

function identity(record, seen) {
    if (!record || typeof record.id !== 'string' || !SAFE_ID.test(record.id) || seen.has(record.id)) {
        throw new TypeError('Invalid or duplicate identifier');
    }
    const order = record.order ?? 0;
    if (!Number.isSafeInteger(order) || order < 0) throw new TypeError('Invalid order');
    seen.add(record.id);
    return { id: record.id, order };
}

export function parseBackup(json) {
    const file = JSON.parse(json);
    if (file?.format !== BACKUP_FORMAT || file.version !== 1 ||
        !Array.isArray(file.presets) || !Array.isArray(file.businesses)) {
        throw new TypeError('Invalid backup format');
    }
    const presetIds = new Set();
    const businessIds = new Set();
    const presets = file.presets.map(record => {
        const ref = identity(record, presetIds);
        const prop = record.prop ?? 'all';
        if (typeof prop !== 'string' || !SAFE_ID.test(prop)) throw new TypeError('Invalid business reference');
        return {
            ...ref, prop,
            titleTH: text(record.titleTH, 512, true), titleEN: text(record.titleEN, 512),
            contentTH: text(record.contentTH, 30000), contentEN: text(record.contentEN, 30000)
        };
    });
    const businesses = file.businesses.map(record => {
        const ref = identity(record, businessIds);
        const color = record.color ?? 'blue';
        const slipType = record.slipType ?? 'none';
        const units = record.units ?? [];
        if (ref.id === 'all' || !COLORS.includes(color) || !SLIP_TYPES.includes(slipType) ||
            !Array.isArray(units) || units.length > 100) throw new TypeError('Invalid business');
        return {
            ...ref, color, slipType,
            nameTH: text(record.nameTH, 512, true), nameEN: text(record.nameEN, 512),
            slipTemplateTH: text(record.slipTemplateTH, 30000), slipTemplateEN: text(record.slipTemplateEN, 30000),
            units: units.map(unit => ({
                code: text(unit?.code, 16, true),
                nameTH: text(unit?.nameTH, 512),
                nameEN: text(unit?.nameEN, 512)
            }))
        };
    });
    return { presets: ordered(presets), businesses: ordered(businesses) };
}

export function planImport(incoming, current) {
    const rows = [];
    const knownBusinesses = new Set(['all', ...current.businesses.map(record => record.id), ...incoming.businesses.map(record => record.id)]);
    for (const collection of ['businesses', 'presets']) {
        const byId = new Map(current[collection].map(record => [record.id, record]));
        const fields = COLLECTION_FIELDS[collection];
        for (const record of incoming[collection]) {
            const old = byId.get(record.id);
            const classification = old
                ? (equal(pick(old, fields), pick(record, fields)) ? 'same' : 'conflict')
                : (collection === 'presets' && !knownBusinesses.has(record.prop) ? 'missingBusiness' : 'add');
            rows.push({ collection, record, classification });
        }
    }
    return rows;
}

export function connectTeamData(db, api) {
    const { collection, doc, getDocsFromServer, onSnapshot, query, where, runTransaction } = api;
    const collections = { presets: collection(db, 'presets'), businesses: collection(db, 'businesses') };
    const reference = (name, id) => doc(collections[name], id);
    const recordFrom = snapshot => snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null;

    async function checkBusiness(transaction, id) {
        if (id && id !== 'all' && !(await transaction.get(reference('businesses', id))).exists()) {
            throw new EditConflict();
        }
    }

    function save(name, fields, original) {
        const ref = original ? reference(name, original.id) : doc(collections[name]);
        return runTransaction(db, async transaction => {
            if (original) compareEdit(name, original, recordFrom(await transaction.get(ref)));
            if (name === 'presets') await checkBusiness(transaction, fields.prop);
            if (original) transaction.update(ref, fields);
            else transaction.set(ref, { ...fields, id: ref.id });
        });
    }

    function removePreset(original) {
        return runTransaction(db, async transaction => {
            const ref = reference('presets', original.id);
            compareEdit('presets', original, recordFrom(await transaction.get(ref)));
            transaction.delete(ref);
        });
    }

    async function removeBusiness(original) {
        const members = await getDocsFromServer(query(collections.presets, where('prop', '==', original.id)));
        return runTransaction(db, async transaction => {
            const ref = reference('businesses', original.id);
            compareEdit('businesses', original, recordFrom(await transaction.get(ref)));
            const records = await Promise.all(members.docs.map(item => transaction.get(item.ref)));
            for (const item of records) {
                if (item.exists() && item.data().prop === original.id) transaction.update(item.ref, { prop: 'all' });
            }
            transaction.delete(ref);
        });
    }

    function reorder(original, ids) {
        if (original.length !== ids.length || new Set(ids).size !== ids.length) throw new EditConflict();
        const byId = new Map(original.map(record => [record.id, record]));
        return runTransaction(db, async transaction => {
            const refs = ids.map(id => reference('presets', id));
            const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
            snapshots.forEach((snapshot, i) => {
                const saved = recordFrom(snapshot);
                const old = byId.get(ids[i]);
                if (!saved || !old || orderOf(saved) !== orderOf(old)) throw new EditConflict();
                if (orderOf(saved) !== i) transaction.update(refs[i], { order: i });
            });
        });
    }

    function importNew(rows, current, uid) {
        const additions = rows.filter(row => row.classification === 'add');
        if (!uid || additions.length > 250) throw new TypeError('Invalid import');
        if (!additions.length) return Promise.resolve({ added: 0, skipped: 0 });
        const incomingBusinessIds = new Set(additions.filter(row => row.collection === 'businesses').map(row => row.record.id));
        const dependencies = [...new Set(additions.filter(row => row.collection === 'presets')
            .map(row => row.record.prop).filter(id => id !== 'all' && !incomingBusinessIds.has(id)))];
        return runTransaction(db, async transaction => {
            const refs = additions.map(({ collection, record }) => reference(collection, record.id));
            const [existing, businesses] = await Promise.all([
                Promise.all(refs.map(ref => transaction.get(ref))),
                Promise.all(dependencies.map(id => transaction.get(reference('businesses', id))))
            ]);
            const orders = { presets: appendOrder(current.presets), businesses: appendOrder(current.businesses) };
            const available = new Set(['all', ...incomingBusinessIds, ...businesses.filter(doc => doc.exists()).map(doc => doc.id)]);
            let added = 0;
            additions.forEach(({ collection, record }, i) => {
                if (existing[i].exists() || (collection === 'presets' && !available.has(record.prop))) return;
                transaction.set(refs[i], { ...record, order: orders[collection]++, importedBy: uid });
                added++;
            });
            return { added, skipped: additions.length - added };
        });
    }

    function watch(receive, onError) {
        const stops = Object.entries(collections).map(([name, ref]) =>
            onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
                receive(name, {
                    records: ordered(snapshot.docs.map(recordFrom)),
                    changed: snapshot.docChanges().length > 0,
                    fromCache: snapshot.metadata.fromCache,
                    pending: snapshot.metadata.hasPendingWrites
                });
            }, onError));
        return () => stops.forEach(stop => stop());
    }

    return { watch, save, removePreset, removeBusiness, reorder, importNew };
}
