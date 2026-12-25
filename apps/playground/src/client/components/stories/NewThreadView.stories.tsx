import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { NewThreadView as Component } from "../NewThreadView";
import { PlaygroundStoreContext } from "../../lib/PlaygroundStoreContext";
import { fixture_providers, fixture_thread } from "./fixtures";
import { createStoryStore } from "./helpers";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/NewThreadView",
};
export default meta;

type Story = StoryObj<typeof Component>;
const store = createStoryStore();

const Default: Story = {
  args: { providers: fixture_providers, defaultCwd: fixture_thread.cwd, isLoading: false, onCreated: fn() },
  render: (args) => (
    <PlaygroundStoreContext value={store}>
      <Component {...args} />
    </PlaygroundStoreContext>
  ),
  beforeEach() {
    store.createThread.mockResolvedValue(fixture_thread.id);
  },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("radio", { name: /Codex/i }));
    await expect(canvas.getByText("Example provider is unavailable.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("radio", { name: /Claude/i }));
    await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Review this{Enter}");
    await expect(store.createThread).toHaveBeenCalledWith({
      cwd: fixture_thread.cwd,
      provider: "claude",
      model: null,
      effort: null,
      permissionMode: "ask",
      text: "Review this",
    });
    await expect(args.onCreated).toHaveBeenCalledWith(fixture_thread.id);
  },
};

export { Default as NewThreadView };
