/**
 * Decides which server folders and remote addresses a request may reach.
 */
import dns from 'dns/promises';
import fs from 'fs/promises';
import net from 'net';
import path from 'path';

export class AccessError extends Error {}

/**
 * ALLOWED_LOCAL_ROOTS lists the folders (separated by commas) that may be read and fixed.
 * Unset: everything in development, nothing in production.
 */
export async function assertLocalPathAllowed(target: string): Promise<string> {
  const roots = (process.env.ALLOWED_LOCAL_ROOTS || '').split(',').map((r) => r.trim()).filter(Boolean);
  const resolved = path.resolve(target);

  if (roots.length === 0) {
    if (process.env.NODE_ENV !== 'production') return resolved;
    throw new AccessError('Local folders are disabled on this server. Use a remote repository, or ask the administrator to set ALLOWED_LOCAL_ROOTS.');
  }

  // Symlinks are resolved first, so a link inside an allowed folder cannot lead outside it.
  const real = await fs.realpath(resolved).catch(() => resolved);
  for (const root of roots) {
    const realRoot = await fs.realpath(root).catch(() => path.resolve(root));
    const relative = path.relative(realRoot, real);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) return real;
  }
  throw new AccessError(`"${target}" is outside the folders this server is allowed to access.`);
}

const privateRanges = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) {
  privateRanges.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  privateRanges.addSubnet(address, prefix, 'ipv6');
}

// BlockList also applies the IPv4 rules to IPv4-mapped IPv6 addresses.
export const isPrivateAddress = (address: string) => privateRanges.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');

/** Only public HTTPS repositories: no SSH (it would use the server's keys), credentials or internal hosts. */
export async function assertPublicGitUrl(raw: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AccessError(`Not a valid repository URL: "${raw}". Use an https:// address.`);
  }
  if (url.protocol !== 'https:') throw new AccessError('Unsupported or invalid Git URL scheme. Only https:// repository URLs are supported.');
  if (url.username || url.password) throw new AccessError('Remove the username or token from the repository URL.');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host)
    ? [host]
    : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (addresses.length === 0) throw new AccessError(`Could not resolve the host "${host}".`);
  if (addresses.some(isPrivateAddress)) throw new AccessError('Repository URLs must point to a public host.');
}
