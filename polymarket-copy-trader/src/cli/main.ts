#!/usr/bin/env node
import { Command } from "commander";
import { registerAuthCommands } from "./commands/auth.js";
import { registerTargetCommands } from "./commands/target.js";
import { registerSizingCommands } from "./commands/sizing.js";
import { registerRiskCommands } from "./commands/risk.js";
import { registerStartCommand } from "./commands/start.js";
import { registerStopCommand } from "./commands/stop.js";
import { registerStatusCommand } from "./commands/status.js";
import { registerDryrunCommand } from "./commands/dryrun.js";
import { registerKillCommand } from "./commands/kill.js";

const program = new Command();

program
  .name("polymarket-copy-trader")
  .description("Copy-trade top Polymarket traders automatically")
  .version("0.1.0");

registerAuthCommands(program);
registerTargetCommands(program);
registerSizingCommands(program);
registerRiskCommands(program);
registerStartCommand(program);
registerStopCommand(program);
registerStatusCommand(program);
registerDryrunCommand(program);
registerKillCommand(program);

program.parse();
