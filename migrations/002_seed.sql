insert into members (id, name) values
  ('m-jarrod', 'Jarrod'),
  ('m-joel', 'Joel'),
  ('m-robby', 'Robby')
on conflict (id) do nothing;

update trip
set
  name = 'Nippon V3',
  window_note = 'May or July, not decided'
where id = 1;

insert into itinerary_items (
  id, day_number, city, start_time, title, notes, category,
  map_url, reservation_url, ticket_url, sort_order, is_sample
) values
  (
    'seed-tky-1-travel', 1, 'Tokyo', null,
    'Arrive at Haneda',
    'Sample plan: land at Haneda (HND) and head into the city. Confirm flights and transfers when dates are set.',
    'travel',
    'https://www.google.com/maps/place/Tokyo+International+Airport+(Haneda)+HND',
    null, null, 0, true
  ),
  (
    'seed-tky-1-sight', 1, 'Tokyo', '18:00',
    'Shibuya Scramble Crossing',
    'Sample evening walk — no reservation needed.',
    'sight',
    'https://www.google.com/maps/place/Shibuya+Scramble+Crossing',
    null, null, 1, true
  ),
  (
    'seed-tky-2-sight', 2, 'Tokyo', '09:30',
    'Meiji Jingu',
    'Sample morning shrine visit. Forested approach from Harajuku side.',
    'sight',
    'https://www.google.com/maps/place/Meiji+Jingu',
    null, null, 0, true
  ),
  (
    'seed-tky-2-activity', 2, 'Tokyo', '13:00',
    'teamLab Planets TOKYO DASHIMA',
    'Sample timed-entry art visit. Buy tickets from the official site when you pick dates.',
    'activity',
    'https://www.google.com/maps/place/teamLab+Planets+TOKYO+DASHIMA',
    'https://planets.teamlab.art/tokyo/e/tickets/',
    null, 1, true
  ),
  (
    'seed-tky-3-sight', 3, 'Tokyo', '09:00',
    'Senso-ji (Asakusa)',
    'Sample classic Tokyo temple market street.',
    'sight',
    'https://www.google.com/maps/place/Senso-ji',
    null, null, 0, true
  ),
  (
    'seed-tky-3-sight2', 3, 'Tokyo', '14:00',
    'Tokyo Skytree',
    'Sample viewpoint. Check same-day tickets on the official site.',
    'sight',
    'https://www.google.com/maps/place/Tokyo+Skytree',
    null,
    'https://www.tokyo-skytree.jp/en/ticket/',
    1, true
  ),
  (
    'seed-tky-3-food', 3, 'Tokyo', '19:00',
    'Toyosu Senkyakubanrai',
    'Sample dinner zone near Toyosu — browse and choose on arrival.',
    'food',
    'https://www.google.com/maps/place/Toyosu+Senkyakubanrai',
    null, null, 2, true
  ),
  (
    'seed-kyo-4-travel', 4, 'Kyoto', '10:00',
    'Shinkansen to Kyoto',
    'Sample intercity move. Reserve seats separately when dates are set.',
    'travel',
    'https://www.google.com/maps/place/Kyoto+Station',
    null, null, 0, true
  ),
  (
    'seed-kyo-4-sight', 4, 'Kyoto', '16:00',
    'Fushimi Inari Taisha',
    'Sample late-day shrine and torii paths.',
    'sight',
    'https://www.google.com/maps/place/Fushimi+Inari-taisha',
    null, null, 1, true
  ),
  (
    'seed-kyo-5-sight', 5, 'Kyoto', '09:00',
    'Kiyomizu-dera',
    'Sample Higashiyama anchor temple. Pay admission at the gate.',
    'sight',
    'https://www.google.com/maps/place/Kiyomizu-dera',
    null, null, 0, true
  ),
  (
    'seed-kyo-5-walk', 5, 'Kyoto', '11:30',
    'Ninenzaka & Sannenzaka',
    'Sample preserved streets between Kiyomizu and Yasaka area.',
    'sight',
    'https://www.google.com/maps/place/Ninenzaka',
    null, null, 1, true
  ),
  (
    'seed-kyo-6-sight', 6, 'Kyoto', '08:30',
    'Arashiyama Bamboo Grove',
    'Sample early walk; combine with Tenryu-ji area if time.',
    'sight',
    'https://www.google.com/maps/place/Arashiyama+Bamboo+Grove',
    null, null, 0, true
  ),
  (
    'seed-kyo-6-sight2', 6, 'Kyoto', '13:00',
    'Kinkaku-ji (Golden Pavilion)',
    'Sample north Kyoto temple circuit.',
    'sight',
    'https://www.google.com/maps/place/Kinkaku-ji',
    null, null, 1, true
  ),
  (
    'seed-osk-7-travel', 7, 'Osaka', '10:00',
    'Train to Osaka',
    'Sample move from Kyoto. Use Osaka Station as the hub.',
    'travel',
    'https://www.google.com/maps/place/Osaka+Station',
    null, null, 0, true
  ),
  (
    'seed-osk-7-food', 7, 'Osaka', '18:30',
    'Dotonbori',
    'Sample neon food street evening.',
    'food',
    'https://www.google.com/maps/place/Dotonbori',
    null, null, 1, true
  ),
  (
    'seed-osk-8-sight', 8, 'Osaka', '09:30',
    'Osaka Castle',
    'Sample castle park and museum area.',
    'sight',
    'https://www.google.com/maps/place/Osaka+Castle',
    null, null, 0, true
  ),
  (
    'seed-osk-9-food', 9, 'Osaka', '09:00',
    'Kuromon Ichiba Market',
    'Sample market breakfast crawl.',
    'food',
    'https://www.google.com/maps/place/Kuromon+Ichiba+Market',
    null, null, 0, true
  ),
  (
    'seed-osk-9-travel', 9, 'Osaka', '14:00',
    'Head toward departure',
    'Sample buffer before flights home — confirm airport (KIX or return to Tokyo) later.',
    'travel',
    'https://www.google.com/maps/place/Osaka+Station',
    null, null, 1, true
  )
on conflict (id) do nothing;

insert into recommendations (id, title, kind, city, note, url, created_by, is_sample) values
  (
    'seed-rec-ramen', 'Ichiran ramen (sample)',
    'restaurant', 'Tokyo',
    'Sample late-night ramen counter idea — pick a branch near your hotel.',
    'https://www.google.com/maps/place/Ichiran+Shibuya',
    null, true
  ),
  (
    'seed-rec-nishiki', 'Nishiki Market (sample)',
    'spot', 'Kyoto',
    'Sample covered market snack walk.',
    'https://www.google.com/maps/place/Nishiki+Market',
    null, true
  ),
  (
    'seed-rec-takoyaki', 'Dotonbori takoyaki stands (sample)',
    'restaurant', 'Osaka',
    'Sample street-food stop while exploring Namba.',
    'https://www.google.com/maps/place/Dotonbori',
    null, true
  )
on conflict (id) do nothing;

insert into chat_messages (id, author_id, role, text, image_id, expense_id, actions, is_demo) values
  (
  'seed-msg-welcome',
  null,
  'assistant',
  'Welcome to Nippon HQ. Rows tagged Sample are placeholder trip ideas you can edit or replace. Pick your name, skim the itinerary, and ask about the day or weather when you are ready.',
  null,
  null,
  '[]'::jsonb,
  false
)
on conflict (id) do nothing;