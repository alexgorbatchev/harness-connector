import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, spyOn } from "storybook/test";

import { UsageView as Component } from "../UsageView";
import { PlaygroundStoreContext } from "../../lib/PlaygroundStoreContext";
import { playgroundApi } from "../../lib/playgroundApi";
import { fixture_limits, fixture_thread } from "./fixtures";
import { createStoryStore } from "./helpers";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/UsageView",
};
export default meta;

type Story = StoryObj<typeof Component>;
const store = createStoryStore();

const Default: Story = {
  args: { limits: fixture_limits, limitErrors: [], now: fixture_thread.updatedAt },
  render: (args) => (
    <PlaygroundStoreContext value={store}>
      <Component {...args} />
    </PlaygroundStoreContext>
  ),
  beforeEach() {
    const usage = spyOn(playgroundApi, "usage").mockResolvedValue({ days: [] });
    return () => usage.mockRestore();
  },
  async play({ canvas, userEvent }) {
    await expect(await canvas.findByText("No usage recorded.")).toBeVisible();
    await expect(playgroundApi.usage).toHaveBeenCalledWith(7);
    await userEvent.click(canvas.getByRole("button", { name: "Today" }));
    await expect(canvas.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
    await expect(playgroundApi.usage).toHaveBeenCalledWith(1);
    await userEvent.click(canvas.getByRole("button", { name: "Refresh limits" }));
    await expect(store.refreshLimits).toHaveBeenCalledWith(true);
  },
};

export { Default as UsageView };
