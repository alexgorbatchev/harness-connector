import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Timeline as Component } from "../Timeline";
import { fixture_thread, fixture_view } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Timeline",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { view: fixture_view, now: fixture_thread.updatedAt },
  async play({ canvas }) {
    await expect(canvas.getByTestId("Timeline--user")).toHaveTextContent("Review this example.");
    await expect(canvas.getByTestId("Timeline--assistant")).toHaveTextContent("Example review complete.");
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
  },
};

export { Default as Timeline };
