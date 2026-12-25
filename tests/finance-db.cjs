const { PGlite } = require("@electric-sql/pglite"),
  assert = require("node:assert/strict"),
  fs = require("fs");
(async () => {
  const db = new PGlite();
  const id = (i) =>
    "'10000000-0000-0000-0000-" + String(i).padStart(12, "0") + "'";
  const w = id(10),
    d = id(11),
    c = id(12);
  const check = async (q, n) =>
    assert.equal(Number((await db.query("select " + q)).rows[0].val), n);
  const receipt = (money, k) =>
    db.exec(
      "select public.receive_prepaid(" +
        [w, d, c, money, "'payment-key-0000" + k + "'"].join(",") +
        ")",
    );
  const add = async (i, n, direction = false, date = "2020-11-01") => {
    await db.exec(
      `insert into ledger_entries values(${id(i)},${w},${direction ? d : c},'expense','${date}');insert into ledger_splits values(${id(i)},${w},${id(i)},${direction ? c : d},${n});`,
    );
  };
  try {
    await db.exec(`create schema private;create role anon;create role authenticated;
create function private.assert_workspace_member(uuid) returns void language sql as $$select null::void$$;
create table payers(workspace_id uuid,id uuid);
insert into payers values(${w},${d}),(${w},${c});
create table ledger_entries(id uuid primary key,workspace_id uuid,payer_id uuid,type text,entry_date date,merchant text,consumption_content text,note text,amount numeric);
create table ledger_splits(id uuid primary key,workspace_id uuid,entry_id uuid,payer_id uuid,amount numeric);
create table settlements(id uuid primary key default gen_random_uuid(),workspace_id uuid,debtor_id uuid,creditor_id uuid,amount numeric,settled_date date,from_date date,to_date date,from_payer_id uuid,to_payer_id uuid,note text,created_at timestamptz default now(),request_key text,unique(workspace_id,request_key));
alter table ledger_splits add unique(workspace_id,id);create table settlement_items(id uuid primary key default gen_random_uuid(),workspace_id uuid,settlement_id uuid references settlements(id) on delete cascade,split_id uuid references ledger_splits(id) on delete restrict,amount numeric check(amount>0));
`);
    await db.exec(
      fs
        .readFileSync(
          "supabase/migrations/20261224182448_settlement_credit_fifo.sql",
          "utf8",
        )
        .replace(/^\uFEFF/, ""),
    );
    await db.exec(`create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create table user_workspaces(workspace_id uuid,user_id uuid);
create function public.export_family_backup_v4(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.create_settlement_atomic(p_workspace_id uuid,date,date,uuid,uuid,numeric,text,uuid,text) returns numeric language sql as $$select ls.amount - coalesce((select 0),0) from ledger_splits ls limit 1$$;`);
    const migrate = () =>
      db.exec(
        fs
          .readFileSync(
            "supabase/migrations/20261225010000_mutual_offsets.sql",
            "utf8",
          )
          .replace(/^\uFEFF/, ""),
      );
    await migrate();
    await db.exec(`alter table ledger_entries add column created_at timestamptz default now(),add column pay_method text,add column category_id uuid;
alter table ledger_splits alter column id set default gen_random_uuid(),add foreign key(entry_id) references ledger_entries(id) on delete cascade;
create table ledger_categories(workspace_id uuid,id uuid);
create schema cron;create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;`);
    await db.exec(
      fs.readFileSync(
        "supabase/migrations/20261226020000_reconcile_edits.sql",
        "utf8",
      ),
    );
    const change = (i, n) =>
      db.exec(
        `select update_ledger_entry_with_details(${w},${id(i)},'2020-11-01','expense',${n},null,null,'new','note',${c},jsonb_build_array(jsonb_build_object('payer_id',${d}::uuid,'amount',${n})),'edited')`,
      );
    const remove = (i) =>
      db.exec("select delete_ledger_entry_atomic(" + [w, id(i)] + ")");
    await add(101, 100);
    await add(102, 75, true);

    await change(101, 100);
    const saved = (await db.query("select id from settlement_offsets")).rows[0]
      .id;
    await change(101, 100);
    assert.equal(
      (await db.query("select id from settlement_offsets")).rows[0].id,
      saved,
    );
    await change(101, 60);
    await check("sum(amount) val from settlement_offsets", 60);
    await remove(101);
    await check("count(*) val from settlement_offsets", 0);
    await remove(102);
    // Releasing payments on both sides may increase an existing matched pair.
    await add(151, 100);
    await receipt(50, 7);
    await add(152, 100, true);
    await db.exec(
      "select receive_prepaid(" +
        [w, c, d, 50, "'reverse-credit-key-07'"] +
        ")",
    );
    await db.exec(
      "select delete_settlement_atomic(" +
        w +
        ",(select id from settlements where debtor_id=" +
        d +
        "))",
    );
    await db.exec(
      "select delete_settlement_atomic(" + w + ",(select id from settlements))",
    );
    await check("sum(amount) val from settlement_offsets", 100);
    await remove(151);
    await remove(152);
    await db.exec(
      "alter table ledger_entries add column bill_instance_id uuid;create table bill_instances(id uuid,workspace_id uuid,amount_due numeric,paid_total numeric,status text,paid_at timestamptz,payment_mode text)",
    );
    await db.exec(
      fs.readFileSync(
        "supabase/migrations/20261224175511_bill_ledger_sync.sql",
        "utf8",
      ),
    );
    await db.exec(`insert into bill_instances values(${id(166)},${w},100,100,'paid',now(),'ledger');
      insert into ledger_entries(id,workspace_id,payer_id,type,entry_date,amount,bill_instance_id)
      values(${id(166)},${w},${c},'expense','2020-11-01',100,${id(166)});
      insert into ledger_splits values(${id(166)},${w},${id(166)},${d},100)`);
    await add(167, 90, true);
    await assert.rejects(change(166, 110), /invalid linked payment/);
    await check("sum(amount) val from settlement_offsets", 90);
    await check("paid_total val from bill_instances", 100);
    await change(166, 65);
    await check(
      "paid_total val from bill_instances where status='partial'",
      65,
    );
    await check("sum(amount) val from settlement_offsets", 65);
    await remove(166);
    await check("paid_total val from bill_instances where status='unpaid'", 0);
    await remove(167);
    await add(201, 100);
    await receipt(150, 1);
    await add(202, 50, false, "2020-12-01");
    const undo = (i) =>
      db.exec(
        "select undo_settlement_item_atomic(" +
          w +
          ",(select id from settlement_items where split_id=" +
          id(i) +
          " limit 1))",
      );
    await undo(201);
    await check("sum(amount) val from settlements", 150);
    await check("sum(amount) val from settlement_items", 50);
    await assert.rejects(remove(202));
    await remove(201);
    await add(203, 35, true);
    await db.exec(
      "select delete_settlement_atomic(" + w + ",(select id from settlements))",
    );
    await check("sum(amount) val from settlement_offsets", 35);
    await remove(202);
    await remove(203);
    const third = id(13);
    await add(301, 100);
    await db.exec(
      `insert into payers values(${w},${third});insert into ledger_entries values(${id(302)},${w},${third},'expense','2020-11-01');insert into ledger_splits values(${id(302)},${w},${id(302)},${c},100)`,
    );
    const pay = () =>
      db.exec(
        "select receive_prepaid(" +
          [w, d, third, 110, "'long-key-for-payment-3'"] +
          ")",
      );
    await pay();
    await pay();
    await check("count(*) val from settlement_items", 2);
    await check(
      "sum(amount) val from settlement_items where route_step<=1",
      100,
    );
    await assert.rejects(undo(301));
    await db.exec(
      "select delete_settlement_atomic(" + w + ",(select id from settlements))",
    );
    await add(303, 50, true, "2099-01-01");
    await db.exec(
      "update ledger_entries set entry_date=current_date where id=" +
        id(303) +
        ";select private.daily_pairs();select private.daily_pairs()",
    );
    await check("sum(amount) val from settlement_offsets", 50);
    console.log(
      "PASS edit metadata, edit financial, delete, credit release, reversal, multi-hop, retry, daily pairs",
    );
  } finally {
    await db.close();
  }
})().catch((e) => {
  console.error(e.message, e.where, e.position);
  process.exitCode = 1;
});
