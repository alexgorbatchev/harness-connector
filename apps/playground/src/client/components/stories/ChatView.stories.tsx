import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ChatView as Component } from "../ChatView";
import { PlaygroundStoreContext } from "../../lib/PlaygroundStoreContext";
import { fixture_models, fixture_thread, fixture_view } from "./fixtures";
import { createStoryStore } from "./helpers";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/ChatView",
};
export default meta;

type Story = StoryObj<typeof Component>;
const store = createStoryStore();

const Default: Story = {
  args: {
    thread: fixture_thread,
    view: fixture_view,
    models: fixture_models,
    homeDirectory: fixture_thread.cwd,
    now: fixture_thread.updatedAt,
  },
  render: (args) => (
    <PlaygroundStoreContext value={store}>
      <Component {...args} />
    </PlaygroundStoreContext>
  ),
  async play({ canvas, userEvent }) {
    await expect(store.loadThread).toHaveBeenCalledWith(fixture_thread.id);
    await expect(canvas.getByRole("heading", { name: fixture_thread.title })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await expect(canvas.queryByRole("status")).not.toBeInTheDocument();
    await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Follow up{Enter}");
    await expect(store.sendMessage).toHaveBeenCalledWith(fixture_thread.id, "Follow up");
  },
};

export { Default as ChatView };
