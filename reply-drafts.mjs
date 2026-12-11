const PREFIX = 'preset-chat:draft:';
const DAY = 24 * 60 * 60 * 1000;

export function createReplyDrafts(storage, clock = Date.now) {
    function load(key) {
        try {
            const record = JSON.parse(storage.getItem(key));
            if (record && Number.isFinite(record.ts) && clock() - record.ts < DAY) return record;
            if (record) storage.removeItem(key);
        } catch {}
        return null;
    }

    const keyFor = (business, type, template) =>
        PREFIX + [business, type, template].map(value => encodeURIComponent(value ?? '')).join(':');

    function read(business, type, template) {
        return load(keyFor(business, type, template));
    }

    function write(business, type, data, template) {
        try {
            storage.setItem(keyFor(business, type, template), JSON.stringify({ ...data, ts: clock() }));
        } catch {}
    }

    function migrate(key, business, type) {
        const record = load(key);
        if (!record) return;
        const target = type === 'slip' ? record.biz : business;
        if (!target || target === 'all') return;
        try {
            const destination = keyFor(target, type);
            if (!load(destination)) storage.setItem(destination, JSON.stringify(record));
            storage.removeItem(key);
        } catch {}
    }

    function cleanExpired() {
        try {
            const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
            for (const key of keys) if (key?.startsWith(PREFIX)) load(key);
        } catch {}
    }

    return { read, write, migrate, cleanExpired };
}
