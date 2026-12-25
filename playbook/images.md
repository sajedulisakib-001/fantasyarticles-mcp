# Images for articles

Every article has a featured image and more images inside the text (2 to 4 in all; 4 to 6 at maximum effort). Each one must
explain or show something the reader needs. No decoration, no repeats.

Images come only from find_images, from the user, or from an image tool the user chose: never copy one from another web page.
Never download a web image with curl, wget, a browser or a script: only this MCP's image tools may fetch one.

## The steps for each image

1. **Find:** `find_images` with 2 to 4 concrete words. Try 2 or 3 searches. It searches several free sources together;
   `source` picks one: `nasa` for space and Earth, `nature` for animals and plants, `art` for old paintings and objects,
   `pexels` and `pixabay` for everyday subjects (they need the user's free keys).
   Found a better free picture on another website? `use_web_image` opens its page and checks the licence. If the page
   refuses programs or gives no clear licence, don't use it another way: choose another picture, or ask the user to check
   and save it themselves.
2. **Look:** `fetch_image` shows you the picture and saves it in `fantasyarticles-images/<article id>` in your working
   folder (pass the folder's path as `folder`). Look at every image before you use it: right subject, right place and time,
   no watermark; if you are not sure, choose another. For history, check the era: clothes, buildings, machines, the date on
   its source page. For a person, make sure it is that person.
3. **Edit** when it helps: `edit_image`. Featured image: ratio `16:9`, width 1200, and a title of 2 to 7 words if it makes
   the picture clearer. Images inside the article: crop and light corrections. Never change what a picture shows, and don't
   recolour historical photos. Look at the result.
4. **Upload:** `upload_image` with `image_ref` (unedited) or `file_path` (edited), alt text, and a caption for images inside
   the article. The licence and credit stay attached; edited copies say "edited".
5. **Place:** the featured image by its id (`image_id`). For the others, paste the `html` that `upload_image` returned
   into the content, next to the text it belongs to. Never write an `img` tag with another address.
6. **Report:** in `check_article`, `images_checked` says what each image shows and why it is right.

`check_article` refuses images that were not uploaded with `upload_image`, not looked at, without alt text or credit, used
twice, or under 600 pixels wide.

## Which image tool? The user chooses

The built-in editor is ready and is the default. During setup, or when the user wants more, show these options and let the
user choose. `check_connection` lists which ones can work on this computer (`machine.image_options`); offer only those.

| Option | Good for | Needs |
|---|---|---|
| **Built-in editor** (`edit_image`) | crops, light and colour, titles; every article | nothing: any system, x64 or ARM, no screen, no Python, free |
| **Canva** or another online design tool with an MCP server | designed thumbnails, templates, brand fonts | an account the user signs in to; some features need a paid plan |
| **GIMP** or another desktop editor with an MCP server | detailed retouching | the program installed, and a computer with a screen |
| **Image generation** (for example the imagegen skill, or the user's own image MCP) | illustrations of ideas nothing real can show | the user's own key; costs money for each image |

- Check the tool's current page before you offer it: name, price and what it needs change. Set up only what the user chose,
  after their yes, following its official instructions. If it doesn't work here, say so and use the built-in editor.
- Ask the user before anything that costs money, every time.
- Edited a licensed image in another tool? Upload it with `file_path` and `derived_from` (its `image_ref`), so its credit
  and licence stay. CC BY-SA pictures keep that licence after editing.
- A generated image is an illustration only, labelled "AI-generated image", and never stands in for a historical, news or
  documentary photo. Pass `generated: true`. History, biography, news and fact-check articles can't use them.
