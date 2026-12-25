/**
 * Jest runs the pure business-logic tests (rule engine, generator,
 * attendance, CSV, reports). These modules never touch the database.
 * @type {import('jest').Config}
 */
module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/tests/unit"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: {
          module: "commonjs",
          moduleResolution: "node",
          esModuleInterop: true,
          isolatedModules: true,
          strict: true,
          target: "ES2020",
        },
      },
    ],
  },
  collectCoverageFrom: ["src/lib/**/*.ts"],
};
