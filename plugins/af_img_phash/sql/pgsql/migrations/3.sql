/* tsqllint-disable set-quoted-identifier */
drop index if exists ttrss_plugin_img_phash_urls_owner_idx;
create index ttrss_plugin_img_phash_urls_owner_idx on ttrss_plugin_img_phash_urls(owner_uid);
