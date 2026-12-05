# Scanner sources
No sources are preloaded. Add only official sites, feeds and APIs whose terms permit automated access.

| Type | Use for |
|---|---|
| RSS / Atom | Official blogs and offer feeds |
| JSON API | Authorised APIs and affiliate feeds |
| Web page | One official offer page, or a listing page with `link_pattern` |

Config JSON keys:
```json
{
  "official_domains": ["example.com"],
  "include_keywords": ["free", "scholarship"],
  "exclude_keywords": ["webinar replay"],
  "link_pattern": "/offers/",
  "items_path": "data.items",
  "fields": {"title": "name", "url": "link", "summary": "description", "expires": "valid_till",
             "price": "price", "original_price": "mrp", "coupon": "code", "image": "image"},
  "is_api": true,
  "auth_secret_name": "SOURCE_EXAMPLE_API_KEY",
  "auth_header": "Authorization"
}
```
- `official_domains` defaults to the source's own host. Links elsewhere stay unverified until you confirm them.
- `items_path`, `fields`, `is_api`, `auth_*` are for JSON sources.

## Amazon and Flipkart
Do not point the scanner at their shopping pages. Amazon has replaced PA-API 5 with its [Creators API](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation), which uses its own sign-in flow; **a Creators API connector is not included**. Until one is added (once you have approved affiliate access), enter these deals manually and paste your affiliate link in *Affiliate URL*. The same applies to Flipkart unless you have an authorised feed that works as a JSON source.
