const LINE_SHARE_URL = 'https://line.me/R/share?';
const MAX_DIRECT_URL_LENGTH = 8000;

export function isLineMobile({ userAgent, userAgentData, maxTouchPoints }) {
    return Boolean(userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(userAgent) ||
        (/Macintosh/i.test(userAgent) && maxTouchPoints > 1));
}

export async function shareLineText(text, { privateDraft = false, openLine, nativeShare, copy }) {
    if (typeof text !== 'string' || !text.trim() || text.trim() === '...') return 'empty';

    if (!privateDraft) {
        const query = new URLSearchParams({ text }).toString().replace(/\+/g, '%20');
        const url = LINE_SHARE_URL + query;
        if (url.length <= MAX_DIRECT_URL_LENGTH) {
            openLine(url);
            return 'line';
        }
    }

    if (nativeShare) {
        try {
            await nativeShare({ text });
            return 'native';
        } catch (error) {
            if (error.name === 'AbortError') return 'cancelled';
        }
    }
    return await copy(text) ? 'copied' : 'unavailable';
}
