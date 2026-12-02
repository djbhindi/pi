import type { AgentTool } from "@earendil-works/pi-agent-core";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, getAssistantTexts, type Harness } from "./harness.ts";

const echoTool: AgentTool = {
	name: "echo",
	label: "Echo",
	description: "Echo text back",
	parameters: Type.Object({ text: Type.String() }),
	execute: async (_id, params) => ({
		content: [{ type: "text", text: (params as { text: string }).text }],
		details: {},
	}),
};

describe("tool_result terminate", () => {
	const harnesses: Harness[] = [];

	afterEach(() => {
		while (harnesses.length > 0) {
			harnesses.pop()?.cleanup();
		}
	});

	async function run(terminates: (text: string) => boolean, calls: string[]): Promise<Harness> {
		const harness = await createHarness({
			tools: [echoTool],
			extensionFactories: [
				(pi) => {
					pi.on("tool_result", async (event) =>
						terminates((event.input as { text: string }).text) ? { terminate: true } : undefined,
					);
				},
			],
		});
		harnesses.push(harness);
		harness.setResponses([
			fauxAssistantMessage(
				calls.map((text) => fauxToolCall("echo", { text })),
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage("follow-up"),
		]);
		await harness.session.prompt("hi");
		return harness;
	}

	it("ends the run when a tool_result handler terminates every result of the batch", async () => {
		const harness = await run(() => true, ["a", "b"]);

		expect(harness.getPendingResponseCount()).toBe(1);
		expect(getAssistantTexts(harness)).not.toContain("follow-up");
		expect(harness.eventsOfType("tool_execution_end").map((event) => event.result.terminate)).toEqual([true, true]);
		expect(harness.session.messages.filter((message) => message.role === "toolResult")).toHaveLength(2);
	});

	it("continues when only some results of the batch terminate", async () => {
		const harness = await run((text) => text === "a", ["a", "b"]);

		expect(harness.getPendingResponseCount()).toBe(0);
		expect(getAssistantTexts(harness)).toContain("follow-up");
	});
});
