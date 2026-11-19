import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { expect, it, vi } from "vitest";
import { LocalSeoRepository } from "./LocalSeoRepository";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));
vi.mock("@/db/runBatch", () => ({}));
const client = createClient({ url: ":memory:" });
const database = drizzle(client);

it("scopes tracker deletion and cascades its schedule, runs and cells", async () => {
  try {
    await client.executeMultiple(
      "pragma foreign_keys=on; create table projects(id text primary key, organization_id text, archived_at text);",
    );
    const migration = readFileSync("drizzle/0042_concerned_kronos.sql", "utf8");
    await client.executeMultiple(
      migration.slice(0, migration.indexOf("CREATE TABLE `report_artifacts`")),
    );
    await client.executeMultiple(`
      insert into projects values ('owner','org',null);
      insert into local_business_profiles(id,project_id,name,address_line_1,locality,region,postal_code,country_code,phone,website_url,latitude,longitude)
        values('profile','owner','Shop','Main','Dallas','TX','75001','US','123','https://example.org',32,-96);
      insert into geo_grid_configs(id,project_id,profile_id,keyword,center_latitude,center_longitude,schedule_interval,next_run_at)
        values('tracker','owner','profile','sign shop',32,-96,'weekly','2020-01-01');
      insert into geo_grid_runs(id,config_id,project_id,grid_size,radius_meters,cells_total) values('run','tracker','owner',3,500,9);
      insert into geo_grid_cells(id,run_id,row_index,column_index,latitude,longitude) values('cell','run',1,1,32,-96);
    `);
    expect(
      await LocalSeoRepository.deleteGeoGridConfig("tracker", "other"),
    ).toBeNull();
    expect(
      await LocalSeoRepository.getDueGeoGridConfigs("2030-01-01"),
    ).toHaveLength(1);
    expect(
      await LocalSeoRepository.deleteGeoGridConfig("tracker", "owner"),
    ).toEqual({ id: "tracker" });
    expect(await LocalSeoRepository.getDueGeoGridConfigs("2030-01-01")).toEqual(
      [],
    );
    for (const table of ["geo_grid_runs", "geo_grid_cells"])
      expect((await client.execute(`select id from ${table}`)).rows).toEqual(
        [],
      );
  } finally {
    client.close();
  }
});
