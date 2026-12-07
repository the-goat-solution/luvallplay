/** A photo's address, only when it is https (the server's store is); anything else shows no picture (components/Picture.tsx). */
export const pictureUrl = (url: string | undefined | null): string | null => (url && /^https:\/\/[^\s/]/i.test(url) ? url : null);
