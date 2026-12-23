import { describe, expect, it } from "vitest";
import { avatarSrc } from "../src/components/MemberAvatar";

describe("member avatars", () => {
  it("maps the four trip names to their photos, ignoring case", () => {
    expect(avatarSrc("Jarrod")).toBe("/avatars/jarrod.jpg");
    expect(avatarSrc(" robby ")).toBe("/avatars/robby.jpg");
    expect(avatarSrc("SAM")).toBe("/avatars/sam.jpg");
    expect(avatarSrc("Joel")).toBe("/avatars/joel.jpg");
  });

  it("leaves other names without a photo", () => {
    expect(avatarSrc("Alex")).toBeNull();
    expect(avatarSrc("")).toBeNull();
    expect(avatarSrc(null)).toBeNull();
  });
});
