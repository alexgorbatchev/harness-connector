import { runStories } from "@alexgorbatchev/storybook-test-runner-bun";

const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
const { port } = reservation;
await reservation.stop(true);

const url = `http://127.0.0.1:${port}`;
const preview = Bun.spawn(
  [
    process.execPath,
    "--bun",
    "run",
    "storybook",
    "dev",
    "--ci",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--exact-port",
  ],
  { stdout: "inherit", stderr: "inherit" },
);

try {
  const deadline = Date.now() + 60_000;
  let ready = false;
  while (preview.exitCode === null && Date.now() < deadline) {
    const response = await fetch(`${url}/iframe.html`).catch(() => undefined);
    if (response?.ok) {
      ready = true;
      break;
    }
    await Bun.sleep(100);
  }
  if (!ready) throw new Error("Storybook preview did not start");
  const results = await runStories({ url });
  const failures = results.filter(({ error }) => error);
  for (const { story, error } of failures) console.error(`${story.title}: ${story.name}\n${error}`);
  console.log(`${results.length - failures.length} of ${results.length} stories passed`);
  if (!results.length || failures.length) process.exitCode = 1;
} finally {
  preview.kill();
  await preview.exited;
}
