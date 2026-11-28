export const releaseVersion = document.querySelector<HTMLMetaElement>('meta[name="quran-release"]')?.content || 'dev';

export async function checkRelease(): Promise<string | null> {
    if (releaseVersion === 'dev') return null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetch('version.json?t=' + Date.now(), { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return null;
        const version = await response.json();
        return typeof version.build === 'string' && /^[a-f0-9]{12}$/.test(version.build)
            ? version.build : null;
    } catch {
        return null;
    } finally {
        window.clearTimeout(timer);
    }
}

export function refreshRelease(build: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set('release', build);
    window.location.replace(url.href);
}
