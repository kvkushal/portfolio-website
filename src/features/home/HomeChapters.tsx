import { HomeRail } from "./HomeRail";
import { SCENE_STILLS } from "./layout";

/**
 * The home page: one section per chapter in src/content/chapters.ts order,
 * with ids from chapterElementId(). Safe to import from server and client
 * code; HomeRail does the work on the client.
 */
export function HomeChapters() {
  return <HomeRail stills={SCENE_STILLS} />;
}
