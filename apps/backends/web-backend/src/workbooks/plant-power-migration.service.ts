import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection, Types } from "mongoose";
import { thermalPowerMegawatts } from "interfaces-mef-types/zod/technical-element";
import { sentence } from "./es-network-migration.service";
import { BACKUP_COLLECTION } from "./uncertainty-migration.service";

const PLANT_POWER_MIGRATION_ID = "plant-power-to-megawatts-2026-12";

const POWER_PATH = "mef.metadata.plantIdentity.thermalPower";

const PLANT_COLLECTIONS = [
  "pos_workbooks",
  "ie_workbooks",
  "hazards_screening_analysis_workbooks",
  "seismic_pra_workbooks",
  "internal_fire_pra_workbooks",
  "internal_flood_pra_workbooks",
  "high_winds_pra_workbooks",
  "external_flood_pra_workbooks",
  "other_hazards_pra_workbooks",
];

interface StoredPlant {
  _id: Types.ObjectId;
  workbookId: string;
  projectId: string;
  mef?: { metadata?: { plantIdentity?: { thermalPower?: number | string } } };
}

@Injectable()
export class PlantPowerMigrationService implements OnModuleInit {
  private readonly logger = new Logger(PlantPowerMigrationService.name);

  constructor(
    @InjectConnection()
    private readonly connection: Connection,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const changed = await this.run();
      if (changed > 0) this.logger.log(`${changed} workbooks now keep the thermal power as a number in MWth.`);
    } catch (error) {
      this.logger.error(`The thermal power conversion stopped. ${sentence(error)} The backend starts anyway.`);
    }
  }

  async run(): Promise<number> {
    let changed = 0;
    for (const name of PLANT_COLLECTIONS) changed += await this.convertAll(name);
    return changed;
  }

  private async convertAll(name: string): Promise<number> {
    const rows = await this.connection.collection<StoredPlant>(name).find({ [POWER_PATH]: { $type: "string" } }).toArray();
    let changed = 0;
    for (const row of rows) {
      try {
        if (await this.convertOne(name, row)) changed += 1;
      } catch (error) {
        this.logger.warn(`Workbook ${row.workbookId} kept its thermal power as text. ${sentence(error)}`);
      }
    }
    return changed;
  }

  private async convertOne(name: string, record: StoredPlant): Promise<boolean> {
    const text = record.mef?.metadata?.plantIdentity?.thermalPower;
    if (typeof text !== "string") return false;
    const megawatts = thermalPowerMegawatts(text);
    await this.connection.collection(BACKUP_COLLECTION).insertOne({
      migration: PLANT_POWER_MIGRATION_ID,
      collection: name,
      workbookId: record.workbookId,
      projectId: record.projectId,
      backedUpAt: new Date(),
      document: record,
    });
    const documents = this.connection.collection<StoredPlant>(name);
    const filter = { _id: record._id, [POWER_PATH]: text };
    const update = megawatts === undefined
      ? await documents.updateOne(filter, { $unset: { [POWER_PATH]: "" } })
      : await documents.updateOne(filter, { $set: { [POWER_PATH]: megawatts } });
    if (update.matchedCount !== 1) {
      this.logger.warn(`Workbook ${record.workbookId} changed during the thermal power conversion. It converts at the next start.`);
      return false;
    }
    if (megawatts === undefined) this.logger.warn(`Workbook ${record.workbookId} had the thermal power "${text}", which holds no number. The value was removed. The backup keeps it.`);
    return true;
  }
}

export { PLANT_POWER_MIGRATION_ID };
