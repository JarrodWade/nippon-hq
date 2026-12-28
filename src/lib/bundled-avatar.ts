// Public portraits shipped with the original profiles. Only a stable profile
// ID may select a portrait in Friends. Never infer identity from a display name.
const AVATARS_BY_ID: Record<string, string> = {
  "m-jarrod": "/avatars/jarrod.jpg",
  "m-robby": "/avatars/robby.jpg",
  "m-sam": "/avatars/sam.jpg",
  "m-joel": "/avatars/joel.jpg",
};

export function bundledAvatar(id: string | null | undefined): string | null {
  return id && Object.hasOwn(AVATARS_BY_ID, id) ? AVATARS_BY_ID[id]! : null;
}
