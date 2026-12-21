import { ConfigError } from "../../src/common/config/config";
import { MigrationError } from "../../src/db/migration-runner";
import { safeStartupFailureReason } from "../../src/common/logging/startup-error";

describe("safeStartupFailureReason", () => {
  it("emits sanitized ConfigError messages that name the variable without secret values", () => {
    const error = new ConfigError("ENCRYPTION_KEY must be base64-encoded 32 bytes");
    const reason = safeStartupFailureReason(error);
    expect(reason).toBe("ENCRYPTION_KEY must be base64-encoded 32 bytes");
    expect(reason).toContain("ENCRYPTION_KEY");
    expect(reason).not.toContain("super-secret-value");
  });

  it("emits the fixed sanitized MigrationError message", () => {
    const reason = safeStartupFailureReason(new MigrationError());
    expect(reason).toBe("Database migration failed");
  });

  it("does not emit arbitrary error messages that could contain secrets", () => {
    const reason = safeStartupFailureReason(
      new Error("provider secret transcript SECRET_VALUE from upstream body"),
    );
    expect(reason).toBeUndefined();
    expect(safeStartupFailureReason("not an error")).toBeUndefined();
  });
});
