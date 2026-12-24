import { expect, it, vi } from "vitest";
import { loadIntentRules, ruleIntent } from "./intent";

vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: { getProjectById: async () => ({ domain: "elfogon.co" }) },
}));
vi.mock(
  "@/server/features/project-context/repositories/ProjectContextRepository",
  () => ({
    ProjectContextRepository: {
      listCompetitors: async () => [
        { name: "El Asador", domain: "instagram.com/elasador" },
        { name: null, domain: "labrasa.co" },
      ],
    },
  }),
);

const rules = { brandTerms: ["burgerland", "sumo"] };

it.each([
  ["Hamburguesas cerca de mí", false, "transactional"],
  ["burger land domicilio", false, "navigational"],
  ["sumo pereira", false, "navigational"],
  ["consumo de calorías", false, "informational"],
  ["mejor receta de hamburguesa", false, "informational"],
  ["menú hamburguesas", true, "commercial"],
  ["frisby", true, "navigational"],
  ["frisby", false, null],
] as const)("%s (Google brand: %s) is %s", (keyword, googleBrand, intent) => {
  expect(ruleIntent(rules, keyword, googleBrand)).toBe(intent);
});

it("learns competitors by name and website, never the network of a social profile", async () => {
  expect(await loadIntentRules("project", "es")).toEqual({
    brandTerms: ["elfogon", "el asador", "labrasa"],
  });
});
