/** Runs once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { storage } = await import('@/lib/storage');
  await storage.recoverInterrupted();
}
