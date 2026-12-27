import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareEdit, connectTeamData, EditConflict, makeBackup, ordered, parseBackup, planImport, reorderVisible } from '../team-data.mjs';

const business = { id: 'house', order: 0, nameTH: 'ที่พัก', nameEN: '', color: 'blue', slipType: 'stay',
    units: [{ code: 'A', nameTH: 'ห้อง A', nameEN: '' }], slipTemplateTH: '', slipTemplateEN: '' };
const preset = { id: 'message', order: 0, prop: 'house', titleTH: 'ข้อความ', titleEN: '', contentTH: 'ต้นฉบับ', contentEN: '' };

test('shared backup round trips and excludes fields outside the shared schema', () => {
    const file = makeBackup([{ ...preset, phone: 'private' }], [{ ...business, units: [{ ...business.units[0], phone: 'private' }] }]);
    assert.deepEqual(parseBackup(JSON.stringify(file)), { presets: [preset], businesses: [business] });
    assert.doesNotMatch(JSON.stringify(file), /private/);
    assert.throws(() => parseBackup(JSON.stringify({ ...file, presets: [preset, preset] })));
});

test('import preview distinguishes new, unchanged, conflicting, and orphaned items', () => {
    const file = { presets: [preset, { ...preset, id: 'fresh' }, { ...preset, id: 'orphan', prop: 'unknown' }],
        businesses: [business] };
    assert.deepEqual(planImport(file, { businesses: [business], presets: [{ ...preset, titleTH: 'ต่างกัน' }] })
        .map(row => row.classification), ['same', 'conflict', 'add', 'missingBusiness']);
});

test('a form opened before someone else edited the document reports a conflict', () => {
    compareEdit('presets', preset, { ...preset, order: 4 });
    assert.throws(() => compareEdit('presets', preset, { ...preset, contentTH: 'แก้จากเครื่องอื่น' }), EditConflict);
    assert.throws(() => compareEdit('businesses', business, null), EditConflict);
});

function stores(initial) {
    const rows = new Map(Object.entries(initial));
    const listeners = new Set();
    const makeDoc = path => ({ id: path.split('/')[1], data: () => rows.get(path), exists: () => rows.has(path) });
    function notify() {
        for (const { name, next } of listeners) next({
            docs: [...rows.keys()].filter(path => path.startsWith(name + '/')).map(makeDoc),
            metadata: { fromCache: false, hasPendingWrites: false },
            docChanges: () => ['changed']
        });
    }
    const api = {
        collection: (_, name) => name,
        doc: (name, id) => name + '/' + (id || 'generated'),
        onSnapshot(name, _, next) {
            const listener = { name, next };
            listeners.add(listener);
            notify();
            return () => listeners.delete(listener);
        },
        async runTransaction(_, callback) {
            const writes = [];
            const result = await callback({
                get: async path => makeDoc(path),
                set: (path, value) => writes.push(() => rows.set(path, value)),
                update: (path, value) => writes.push(() => rows.set(path, { ...rows.get(path), ...value })),
                delete: path => writes.push(() => rows.delete(path))
            });
            writes.forEach(fn => fn());
            notify();
            return result;
        }
    };
    return { rows, makeStore: () => connectTeamData({}, api) };
}

test('two clients see committed updates and the stale client cannot overwrite them', async () => {
    const db = stores({ 'presets/message': preset, 'businesses/house': business });
    const first = db.makeStore();
    const second = db.makeStore();
    let observed;
    const stop = second.watch((name, state) => { if (name === 'presets') observed = state.records[0]; });
    await first.save('presets', { contentTH: 'ฉบับใหม่' }, preset);
    assert.equal(observed.contentTH, 'ฉบับใหม่');
    await assert.rejects(() => second.save('presets', { titleTH: 'แก้จากฉบับเก่า' }, preset), EditConflict);
    await assert.rejects(() => first.save('presets', { ...preset, prop: 'removed' }), EditConflict);
    stop();
});

test('moving filtered presets in either direction leaves hidden rows in place', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((id, order) => ({ id, order }));
    const moved = reorderVisible(rows, ['a', 'c', 'e'], 'a', 'e');
    assert.deepEqual(ordered(moved).map(row => row.id), ['c', 'b', 'e', 'd', 'a']);
    assert.deepEqual(reorderVisible(moved, ['c', 'e', 'a'], 'a', 'c'), rows);
    assert.deepEqual(rows.map(row => row.order), [0, 1, 2, 3, 4]);
    assert.equal(reorderVisible(rows, ['a'], 'a', 'a'), rows);
    assert.throws(() => reorderVisible(rows, ['c', 'a'], 'c', 'a'), EditConflict);
    assert.throws(() => reorderVisible(rows, ['a', 'gone'], 'a', 'gone'), EditConflict);
});

test('a filtered move persists with tied orders and rejects stale changes atomically', async () => {
    const rows = [preset, { ...preset, id: 'other', prop: 'inn' }, { ...preset, id: 'shared', prop: 'all', order: 7 }];
    const db = stores(Object.fromEntries(rows.map(row => ['presets/' + row.id, row])));
    const store = db.makeStore();
    const moved = reorderVisible(rows, ['message', 'shared'], 'shared', 'message');
    await store.reorder(rows, moved.map(row => row.id));
    await assert.rejects(() => store.reorder(rows, ['other', 'message', 'shared']), EditConflict);
    let observed;
    const stop = db.makeStore().watch((name, state) => { if (name === 'presets') observed = state.records; });
    assert.deepEqual(observed, moved);
    stop();
});

test('additive import preserves an ID created since preview and repeating it adds nothing', async () => {
    const db = stores({ 'presets/message': preset, 'businesses/house': business });
    const store = db.makeStore();
    const current = { presets: [], businesses: [business] };
    const preview = planImport({ presets: [preset, { ...preset, id: 'new' }], businesses: [] }, current);
    assert.deepEqual(await store.importNew(preview, current, 'admin'), { added: 1, skipped: 1 });
    assert.deepEqual(await store.importNew(preview, current, 'admin'), { added: 0, skipped: 2 });
    assert.equal(db.rows.get('presets/message').contentTH, 'ต้นฉบับ');
    assert.equal(db.rows.get('presets/new').importedBy, 'admin');
});
