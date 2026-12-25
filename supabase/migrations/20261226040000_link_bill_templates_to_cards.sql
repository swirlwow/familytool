-- Links a recurring card bill to a card in card_books, by holder and card name.
-- Existing rows stay unlinked and keep their current behaviour.
alter table public.bill_templates
  add column if not exists card_holder text,
  add column if not exists card_name text;

alter table public.bill_templates
  add constraint bill_templates_card_link_check check (
    (card_holder is null and card_name is null)
    or (
      card_holder is not null
      and card_holder in ('me', 'husband')
      and card_name is not null
      and btrim(card_name) <> ''
      and payment_mode = 'status_only'
    )
  );

-- One card has one statement a month, so only one recurring bill may stand for it.
create unique index if not exists bill_templates_card_link_unique
  on public.bill_templates (workspace_id, card_holder, card_name)
  where card_name is not null;
