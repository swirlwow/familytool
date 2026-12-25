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
    // The release under test must also be safe on top of the earlier migrations.
    await db.exec(`create table workspaces(id uuid primary key);insert into workspaces values(${w});
create function public.create_ledger_entry_with_details(p_w uuid,p_date date,p_type text,p_amount numeric,uuid,text,text,text,p_bill uuid,p_payer uuid,jsonb,text,text) returns uuid language sql as
$$insert into public.ledger_entries(id,workspace_id,payer_id,type,entry_date,amount,bill_instance_id) values(gen_random_uuid(),p_w,p_payer,p_type,p_date,p_amount,p_bill) returning id$$;
alter table ledger_entries add column request_key text;
alter table bill_instances add column name_snapshot text;
insert into settlements(id,workspace_id,settled_date) values(${id(400)},${w},'2020-01-01');`);
    for (const name of [
      "20260903021238_create_investment_tracking",
      "20260903082634_extend_investment_events",
      "20260903222606_unique_investment_order_number",
      "20260904015322_scope_investment_order_number_by_account_date",
      "20261226030000_payment_dates_and_atomic_import",
    ])
      await db.exec(
        fs.readFileSync("supabase/migrations/" + name + ".sql", "utf8").replace(/^\uFEFF/, ""),
      );
    // M3: the default follows the Taiwan calendar; existing dates are untouched.
    await db.exec(`insert into settlements(id,workspace_id) values(${id(401)},${w})`);
    await check(
      `count(*) val from settlements where id=${id(401)} and settled_date=(now() at time zone 'Asia/Taipei')::date or id=${id(400)} and settled_date='2020-01-01'`,
      2,
    );
    assert.match(
      (await db.query("select pg_get_expr(adbin,adrelid) d from pg_attrdef where adrelid='settlements'::regclass and pg_get_expr(adbin,adrelid) like '%now%date%'")).rows[0].d,
      /Asia\/Taipei/,
    );
    await db.exec(`delete from settlements`);
    // M4: the paid date is the latest linked payment date in Taiwan.
    const payBill = (n, date, key) =>
      db.exec(`select pay_bill_to_ledger_atomic(${w},${id(410)},${n},'${date}',${c},null,null,null,null,'[]','${key}-long-request-key')`);
    const paidOn = async (date) =>
      assert.equal(
        (await db.query(`select (paid_at at time zone 'Asia/Taipei')::text d from bill_instances where id=${id(410)}`)).rows[0].d,
        date && date + " 00:00:00",
      );
    await db.exec(`insert into bill_instances values(${id(410)},${w},100,0,'unpaid',null,'ledger','bill')`);
    await payBill(40, "2020-11-05", "a");
    await paidOn(null);
    await payBill(60, "2020-11-03", "b");
    await paidOn("2020-11-05");
    await db.exec(`update ledger_entries set entry_date='2020-11-09',amount=60 where bill_instance_id=${id(410)} and amount=60`);
    await paidOn("2020-11-09");
    await db.exec(`update ledger_entries set note='x',amount=60,entry_date=entry_date where bill_instance_id=${id(410)} and amount=60`);
    await paidOn("2020-11-09");
    await db.exec(`update ledger_entries set amount=50 where bill_instance_id=${id(410)} and amount=60`);
    await paidOn(null);
    await db.exec(`update ledger_entries set amount=60 where bill_instance_id=${id(410)} and amount=50`);
    await paidOn("2020-11-09");
    await db.exec(`delete from ledger_entries where bill_instance_id=${id(410)}`);
    await paidOn(null);
    await db.exec(`delete from bill_instances`);
    // M12: one bad row leaves nothing behind.
    const trade = (type, order, account = 420) => ({
      account_id: id(account).slice(1, -1), security_id: id(421).slice(1, -1), transaction_type: type, trade_date: "2020-11-01",
      quantity: 10, price: 5, fee: 1, tax: 0, cash_amount: 0, settlement_amount: null, order_number: order, currency: "TWD", source: "csv", note: null,
    });
    const importRows = (trades) =>
      db.query("select import_investments_atomic($1,$2,$3,$4) val", [
        w.slice(1, -1),
        JSON.stringify([{ id: id(420).slice(1, -1), name: "A", currency: "TWD" }]),
        JSON.stringify([{ id: id(421).slice(1, -1), symbol: "2330", name: "S", market: "TWSE", currency: "TWD" }]),
        JSON.stringify(trades),
      ]);
    const nothingImported = () =>
      check("(select count(*) from investment_accounts)+(select count(*) from investment_securities)+(select count(*) from investment_transactions) val", 0);
    await assert.rejects(importRows([trade("buy", "1"), trade("sell", "1")]), /investment_transactions_order_unique_idx/);
    await nothingImported();
    await assert.rejects(importRows([trade("buy", "1"), trade("sell", "2", 999)]), /foreign key/);
    await nothingImported();
    assert.equal((await importRows([trade("buy", "1"), trade("sell", "2"), trade("buy", "3")])).rows[0].val, 3);
    assert.deepEqual(
      (await db.query("select order_number o from investment_transactions order by created_at")).rows.map((r) => r.o),
      ["1", "2", "3"],
    );
    await db.exec(`insert into bill_instances values(${id(166)},${w},100,100,'paid',now(),'ledger','bill');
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
    await db.exec(
      `create table bill_templates(id int,workspace_id uuid,payment_mode text);insert into bill_templates values(1,${w},'status_only'),(2,${w},'status_only'),(3,${w},'ledger');` +
        fs.readFileSync(
          "supabase/migrations/20261226040000_link_bill_templates_to_cards.sql",
          "utf8",
        ),
    );
    await check("count(*) val from bill_templates where card_name is null", 3);
    const linkCard = (i, holder, name) =>
      db.exec(
        `update bill_templates set card_holder=${holder},card_name=${name} where id=${i}`,
      );
    await linkCard(1, "'me'", "'card'");
    await assert.rejects(linkCard(2, "'me'", "'card'"), /unique/);
    await assert.rejects(linkCard(3, "'me'", "'other'"), /card_link_check/);
    await assert.rejects(linkCard(2, "null", "'other'"), /card_link_check/);
    await linkCard(2, "'husband'", "'card'");
    console.log(
      "PASS edit metadata, edit financial, delete, credit release, reversal, multi-hop, retry, daily pairs, payment dates, atomic import, card links",
    );
  } finally {
    await db.close();
  }
})().catch((e) => {
  console.error(e.message, e.where, e.position);
  process.exitCode = 1;
});
