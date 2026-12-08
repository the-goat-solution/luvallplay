/**
 * A photo's address, only when it is https (the server's store is) or an inline image (data:image/…, which can't run
 * anything: Settings shows the picture just saved this way on a server with no store); anything else shows no picture
 * (components/Picture.tsx).
 */
export const pictureUrl = (url: string | undefined | null): string | null => (url && /^(https:\/\/[^\s/]|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(url) ? url : null);
