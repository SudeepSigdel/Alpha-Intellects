import type { ActionProposal, ModelAction } from '../contracts/action-schema';
import { createActionProposal, parseModelAction } from '../model/action-contract';
import { getLocalModelManager } from '../model/local-model-manager';
import type { Model, ModelResponse } from '../model/types';
import type { ReadyPlanningResult } from './planner';

export interface ModelInferenceResult {
  proposal: ActionProposal;
  modelAction: ModelAction;
  rawOutput: string;
  usage: ModelResponse['usage'];
  latencyMs: number | undefined;
}

export interface ModelInferenceOptions {
  model?: Model;
}

export async function inferPlannedAction(
  plan: ReadyPlanningResult,
  options: ModelInferenceOptions = {},
): Promise<ModelInferenceResult> {
  const manager = options.model ? null : getLocalModelManager();
  const model = options.model ?? manager!.getModel();

  try {
    if (manager) {
      await manager.prepare();
    } else {
      await model.initialize();
    }
    const response = await model.generate({
      task: plan.request.goal,
      context: plan.domContext,
      snapshot: plan.request.snapshot,
      prompt: plan.prompt,
      requestId: plan.request.requestId,
      taskContext: plan.request.taskContext,
    });

    const modelAction = parseModelAction(response.text);
    const proposal = createActionProposal(
      modelAction,
      plan.request.requestId,
      plan.request.snapshot.snapshotId,
    );

    return {
      proposal,
      modelAction,
      rawOutput: response.text,
      usage: response.usage,
      latencyMs: response.latencyMs,
    };
  } finally {
    if (options.model) {
      await model.dispose();
    }
  }
}
