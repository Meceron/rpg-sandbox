// Which build this server is: the commit and the time the Docker image was built (the image gets them as build arguments, see the
// Dockerfile and the CI workflow), and when this process started. A development server has no build: it says so.
const STARTED = new Date().toISOString();

export interface BuildInfo {
  /** The commit of the build (full hash), or null (a development server, an image built by hand). */
  sha: string | null;
  /** When the image was built (ISO time), or null. */
  builtAt: string | null;
  /** "owner/name" of the repository on GitHub, to link the commit, or null. */
  repo: string | null;
  /** When this server process started (ISO time). */
  startedAt: string;
  /** The module profile (full / framework). */
  profile: string;
}

/** The build the environment describes; values that are not what they should be (a hash, a time, owner/name) are ignored, never shown. */
export function buildInfo(env: NodeJS.ProcessEnv = process.env, startedAt: string = STARTED): BuildInfo {
  const sha = /^[0-9a-f]{7,40}$/i.test(env.HEXA_BUILD_SHA ?? '') ? env.HEXA_BUILD_SHA!.toLowerCase() : null;
  const time = env.HEXA_BUILD_TIME ?? '';
  const builtAt = time && Number.isFinite(Date.parse(time)) ? new Date(time).toISOString() : null;
  const repo = /^\w[\w.-]{0,99}\/\w[\w.-]{0,99}$/.test(env.HEXA_BUILD_REPO ?? '') ? env.HEXA_BUILD_REPO! : null;
  return { sha, builtAt, repo, startedAt, profile: env.HEXA_PROFILE?.trim() || 'full' };
}
