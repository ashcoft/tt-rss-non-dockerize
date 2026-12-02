/* tsqllint-disable set-quoted-identifier */
alter table ttrss_plugin_img_phash_urls add column if not exists duplicate_of varchar(250);
alter table ttrss_plugin_img_phash_urls add column if not exists dupe_similarity smallint;
