-- A ramp between floors (BUILD_PLAN.md, change 5). JKB's floor 3 north wing reaches
-- the elevator step-free only by a ramp up to floor 4. Stairs edges aren't accessible,
-- so ramps get their own node and edge type: accessible, and drawn and costed by length.
-- Postgres named the inline column checks from the first migration <table>_<column>_check.
alter table nodes drop constraint nodes_node_type_check,
  add constraint nodes_node_type_check check (node_type in
    ('junction', 'door', 'entrance', 'stairs', 'elevator', 'ramp', 'outdoor'));

alter table edges drop constraint edges_edge_type_check,
  add constraint edges_edge_type_check check (edge_type in
    ('hallway', 'doorway', 'stairs', 'elevator', 'ramp', 'outdoor'));
