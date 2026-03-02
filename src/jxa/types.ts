export class OmniFocusError extends Error {
  constructor(
    message: string,
    public readonly omniFocusErrorType?: string,
  ) {
    super(message);
    this.name = "OmniFocusError";
  }
}

export class OmniFocusNotRunningError extends OmniFocusError {
  constructor() {
    super(
      "OmniFocus is not running. Please launch OmniFocus and try again.",
      "NotRunning",
    );
    this.name = "OmniFocusNotRunningError";
  }
}

export class OmniFocusPermissionError extends OmniFocusError {
  constructor() {
    super(
      "Automation permission denied. Please grant access in System Settings > Privacy & Security > Automation.",
      "PermissionDenied",
    );
    this.name = "OmniFocusPermissionError";
  }
}
