-- Several files or photos on a hotel, idea, or flight. Existing confirmation photos stay.

alter table images add column filename text;

alter table stays add column documents jsonb not null default '[]'::jsonb;
alter table ideas add column documents jsonb not null default '[]'::jsonb;
alter table flights add column documents jsonb not null default '[]'::jsonb;

update stays s
set documents = jsonb_build_array(
  jsonb_build_object(
    'id', s.confirmation_image_id,
    'name', coalesce(i.filename, 'Confirmation photo'),
    'mime', coalesce(i.mime, 'image/jpeg')
  )
)
from images i
where s.confirmation_image_id is not null
  and s.confirmation_image_id <> ''
  and i.id = s.confirmation_image_id
  and s.documents = '[]'::jsonb;

update stays
set documents = jsonb_build_array(
  jsonb_build_object('id', confirmation_image_id, 'name', 'Confirmation photo', 'mime', 'image/jpeg')
)
where confirmation_image_id is not null
  and confirmation_image_id <> ''
  and documents = '[]'::jsonb;

update ideas i
set documents = jsonb_build_array(
  jsonb_build_object(
    'id', i.confirmation_image_id,
    'name', coalesce(img.filename, 'Confirmation photo'),
    'mime', coalesce(img.mime, 'image/jpeg')
  )
)
from images img
where i.confirmation_image_id is not null
  and i.confirmation_image_id <> ''
  and img.id = i.confirmation_image_id
  and i.documents = '[]'::jsonb;

update ideas
set documents = jsonb_build_array(
  jsonb_build_object('id', confirmation_image_id, 'name', 'Confirmation photo', 'mime', 'image/jpeg')
)
where confirmation_image_id is not null
  and confirmation_image_id <> ''
  and documents = '[]'::jsonb;
