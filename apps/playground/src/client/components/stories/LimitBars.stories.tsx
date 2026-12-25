import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { LimitBars as Component } from "../LimitBars";
import { fixture_limits, fixture_thread } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/LimitBars",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { limits: fixture_limits, now: fixture_thread.updatedAt, density: "comfortable" },
  async play({ canvas }) {
    await expect(
      canvas.getByRole("meter", { name: "claude Session", value: { now: 37, min: 0, max: 100 } }),
    ).toBeVisible();
    await expect(canvas.getByText("37%")).toBeVisible();
  },
};

export { Default as LimitBars };
