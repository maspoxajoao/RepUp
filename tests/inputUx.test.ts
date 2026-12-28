import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  propagateSetWeight,
  sanitizeNumericInput,
  type PropagatableSet,
} from "@/components/SmartInputs";

interface TestSet extends PropagatableSet {
  setNumber: number;
}

describe("SmartInputs — sanitizeNumericInput", () => {
  it("sanitiza entradas inteiras removendo letras e zeros à esquerda redundantes", () => {
    assert.equal(sanitizeNumericInput("", "integer"), "");
    assert.equal(sanitizeNumericInput("abc", "integer"), "");
    assert.equal(sanitizeNumericInput("0", "integer"), "0");
    assert.equal(sanitizeNumericInput("00", "integer"), "0");
    assert.equal(sanitizeNumericInput("010", "integer"), "10");
    assert.equal(sanitizeNumericInput("007a5b", "integer"), "75");
    assert.equal(sanitizeNumericInput("12,5", "integer"), "125");
  });

  it("sanitiza entradas decimais preservando apenas o primeiro separador (vírgula ou ponto)", () => {
    assert.equal(sanitizeNumericInput("", "decimal"), "");
    assert.equal(sanitizeNumericInput("xyz", "decimal"), "");
    assert.equal(sanitizeNumericInput("0", "decimal"), "0");
    assert.equal(sanitizeNumericInput("010", "decimal"), "10");
    assert.equal(sanitizeNumericInput("00,5", "decimal"), "0,5");
    assert.equal(sanitizeNumericInput("0,5", "decimal"), "0,5");
    assert.equal(sanitizeNumericInput(",5", "decimal"), ",5");
    assert.equal(sanitizeNumericInput("12,5.3,4", "decimal"), "12,534");
    assert.equal(sanitizeNumericInput("60.2.5kg", "decimal"), "60.25");
  });
});

describe("SmartInputs — propagateSetWeight", () => {
  it("replica a carga da série editada para as séries seguintes não editadas e não concluídas", () => {
    const sets: TestSet[] = [
      { setNumber: 1, weightKg: "0", completed: false },
      { setNumber: 2, weightKg: "0", completed: false },
      { setNumber: 3, weightKg: "0", completed: false },
      { setNumber: 4, weightKg: "0", completed: false },
    ];

    const updated = propagateSetWeight(sets, 0, "10", true);
    assert.deepEqual(
      updated.map((s) => s.weightKg),
      ["10", "10", "10", "10"],
    );
    assert.equal(updated[0].manualWeightEdited, true);
    assert.equal(updated[1].manualWeightEdited, undefined);
  });

  it("para a propagação na primeira série concluída ou editada manualmente", () => {
    const sets = [
      { setNumber: 1, weightKg: "10", completed: false, manualWeightEdited: true },
      { setNumber: 2, weightKg: "10", completed: false },
      { setNumber: 3, weightKg: "14", completed: false, manualWeightEdited: true },
      { setNumber: 4, weightKg: "14", completed: false },
    ];

    const updated = propagateSetWeight(sets, 0, "12", true);
    assert.deepEqual(
      updated.map((s) => s.weightKg),
      ["12", "12", "14", "14"],
    );

    const setsWithCompleted = [
      { setNumber: 1, weightKg: "0", completed: false },
      { setNumber: 2, weightKg: "10", completed: true },
      { setNumber: 3, weightKg: "0", completed: false },
    ];
    const updatedCompleted = propagateSetWeight(setsWithCompleted, 0, "15", true);
    assert.deepEqual(
      updatedCompleted.map((s) => s.weightKg),
      ["15", "10", "0"],
    );
  });

  it("não propaga nem marca edição manual quando isUserInput é false (focus-clear)", () => {
    const sets: TestSet[] = [
      { setNumber: 1, weightKg: "60", completed: false },
      { setNumber: 2, weightKg: "60", completed: false },
      { setNumber: 3, weightKg: "60", completed: false },
    ];

    const cleared = propagateSetWeight(sets, 0, "", false);
    assert.deepEqual(
      cleared.map((s) => s.weightKg),
      ["", "60", "60"],
    );
    assert.equal(cleared[0].manualWeightEdited, undefined);
  });
});
