#!/usr/bin/env python3
"""Source of truth for the tool registry. Edit here, run to regenerate src/registry.json."""
import json, pathlib

# slug | name | category | description | icon | popular(1/0)
RAW = """
merge-pdf|Merge PDF|PDF|Combine multiple PDF files into one document|🧩|1
split-pdf|Split PDF|PDF|Split a PDF into separate pages or page ranges|✂️|1
compress-pdf|Compress PDF|PDF|Reduce PDF file size in your browser|🗜️|1
jpg-to-pdf|JPG to PDF|PDF|Convert JPG and PNG images into a PDF|🖼️|1
pdf-to-jpg|PDF to JPG|PDF|Convert PDF pages into JPG images|📄|1
pdf-to-text|PDF to Text|PDF|Extract plain text from a PDF file|📝|0
pdf-to-markdown|PDF to Markdown|PDF|Extract PDF text as Markdown|⬇️|0
rotate-pdf|Rotate PDF|PDF|Rotate PDF pages 90, 180 or 270 degrees|🔄|0
delete-pdf-pages|Delete PDF Pages|PDF|Remove unwanted pages from a PDF|🗑️|0
extract-pdf-pages|Extract PDF Pages|PDF|Save selected pages as a new PDF|📑|0
rearrange-pdf|Rearrange PDF Pages|PDF|Reorder pages in a PDF document|🔀|0
add-page-numbers|Add Page Numbers|PDF|Add page numbers to every PDF page|🔢|0
add-watermark-pdf|Add Watermark to PDF|PDF|Stamp text watermark across PDF pages|💧|0
extract-images-pdf|Extract Images from PDF|PDF|Pull embedded images out of a PDF|🎞️|0
text-to-pdf|Text to PDF|PDF|Turn plain text into a clean PDF|✍️|0
crop-pdf|Crop PDF Pages|PDF|Trim margins from PDF pages|📐|0
sign-pdf|Sign PDF|PDF|Draw your signature and place it on a PDF|🖊️|0
compress-image|Compress Image|Image|Reduce image file size with quality control|🗜️|1
resize-image|Resize Image|Image|Change image width and height in pixels|↔️|1
resize-image-kb|Resize Image to Exact KB|Image|Compress an image to a target size like 20KB or 50KB|🎯|1
photo-resize-form|Photo Resize for Forms|Image|Resize photo to exact KB and dimensions for exam and govt forms|🪪|1
signature-resize|Signature Resize|Image|Resize signature image to exact KB for online forms|✒️|1
convert-image|Image Converter|Image|Convert between PNG, JPG and WebP|🔁|1
heic-to-jpg|HEIC to JPG|Image|Convert iPhone HEIC photos to JPG|🍎|1
crop-image|Crop Image|Image|Crop an image to any area or aspect ratio|✂️|0
rotate-flip-image|Rotate & Flip Image|Image|Rotate or mirror an image|🔄|0
black-and-white|Black & White Photo|Image|Convert a photo to grayscale|⬛|0
invert-colors|Invert Image Colors|Image|Create a negative of your image|🌗|0
pixelate-image|Pixelate Image|Image|Blur faces or areas with pixelation|🧱|0
blur-image|Blur Image|Image|Apply adjustable blur to an image|🌫️|0
sharpen-image|Sharpen Image|Image|Make a soft image look crisper|🔍|0
add-border-image|Add Border to Image|Image|Add a coloured frame around an image|🖼️|0
rounded-corners|Rounded Corners|Image|Round the corners of an image with transparency|⭕|0
join-images|Join Images|Image|Stitch images side by side or stacked|🧵|0
split-image|Split Image|Image|Cut an image into grid pieces|🍰|0
collage-maker|Photo Collage Maker|Image|Combine photos into a collage grid|🎨|0
passport-photo|Passport Photo Maker|Image|Make passport-size photos on a printable sheet|📸|1
favicon-generator|Favicon Generator|Image|Create favicon PNGs and ICO from an image|⭐|0
image-size-checker|Image Size Checker|Image|Check image dimensions, format and file size|📏|0
image-to-text-ocr|Image to Text (OCR)|Image|Extract text from an image using OCR in your browser|🔠|1
upscale-image|Upscale Image|Image|Enlarge an image to 2x or 4x size|🔎|0
color-palette-extractor|Colour Palette Extractor|Image|Extract dominant colours from an image|🎨|0
color-picker-image|Colour Picker from Image|Image|Pick exact colour codes from any image|💧|0
exif-viewer|Image Metadata (EXIF) Viewer|Metadata & Privacy|See camera, date, settings and GPS hidden in a photo|🔎|1
exif-remover|Remove Image Metadata|Metadata & Privacy|Strip EXIF and GPS location data from a photo|🧹|1
edit-image-metadata|Edit Image Metadata|Metadata & Privacy|View and edit EXIF tags of a JPG photo|✏️|0
gps-from-photo|GPS Location from Photo|Metadata & Privacy|Find where a photo was taken from its GPS data|📍|0
pdf-metadata|PDF Metadata Viewer|Metadata & Privacy|See title, author and creator stored in a PDF|📄|0
pdf-metadata-editor|PDF Metadata Editor & Remover|Metadata & Privacy|Edit or remove title, author and other PDF metadata|🧹|0
file-checksum|File Checksum Verifier|Metadata & Privacy|Compute SHA-256 and SHA-1 hash of any file|🔐|0
word-counter|Word Counter|Text|Count words, characters, sentences and reading time|🔢|1
case-converter|Case Converter|Text|Convert text to UPPER, lower, Title, camelCase and more|Aa|1
remove-duplicate-lines|Remove Duplicate Lines|Text|Delete repeated lines from a list|🧹|0
sort-lines|Sort Lines|Text|Sort lines A-Z, Z-A or by length|↕️|0
remove-extra-spaces|Remove Extra Spaces|Text|Clean up double spaces and blank lines|␣|0
find-and-replace|Find & Replace|Text|Replace words or patterns in text|🔍|0
text-diff|Text Difference Checker|Text|Compare two texts and highlight differences|⚖️|0
lorem-ipsum|Lorem Ipsum Generator|Text|Generate placeholder text for designs|📜|0
slug-generator|Slug Generator|Text|Create clean URL slugs from titles|🔗|0
reverse-text|Reverse Text|Text|Reverse characters, words or lines|↩️|0
remove-line-breaks|Remove Line Breaks|Text|Join broken lines into paragraphs|↵|0
text-to-speech|Text to Speech|Text|Listen to any text read aloud in your browser|🔊|0
extract-emails-urls|Extract Emails & URLs|Text|Pull all emails and links out of text|📧|0
json-formatter|JSON Formatter & Validator|Developer|Format, validate and minify JSON|{ }|1
json-to-csv|JSON to CSV|Developer|Convert JSON arrays to CSV|⇄|0
csv-to-json|CSV to JSON|Developer|Convert CSV data to JSON|⇄|0
xml-formatter|XML Formatter|Developer|Format and validate XML|🏷️|0
sql-formatter|SQL Formatter|Developer|Beautify SQL queries|🗄️|0
base64|Base64 Encode / Decode|Developer|Encode or decode Base64 text and files|🔡|1
url-encode|URL Encode / Decode|Developer|Percent-encode or decode URLs|🔗|0
jwt-decoder|JWT Decoder|Developer|Decode JSON Web Token header and payload|🎫|1
uuid-generator|UUID Generator|Developer|Generate random UUID v4 values|🆔|0
hash-generator|Hash Generator|Developer|MD5-style SHA-1, SHA-256 and SHA-512 hashes of text|#️⃣|0
regex-tester|Regex Tester|Developer|Test regular expressions with live matches|🧪|1
hex-rgb|HEX to RGB Converter|Developer|Convert colour codes between HEX, RGB and HSL|🎨|0
css-minifier|CSS Minifier|Developer|Minify CSS to reduce file size|🎨|0
js-minifier|JavaScript Minifier|Developer|Minify JavaScript code safely|📜|0
html-formatter|HTML Formatter|Developer|Beautify messy HTML markup|🌐|0
cron-generator|Cron Expression Generator|Developer|Build cron schedules with plain-English preview|⏰|0
timestamp-converter|Unix Timestamp Converter|Developer|Convert epoch timestamps to dates and back|🕐|0
markdown-to-html|Markdown to HTML|Developer|Convert Markdown to HTML with live preview|⬇️|0
color-shades|Colour Shades Generator|Developer|Generate tints and shades of any colour|🌈|0
gradient-generator|CSS Gradient Generator|Developer|Create CSS gradients visually|🌈|0
box-shadow-generator|Box Shadow Generator|Developer|Design CSS box-shadows with sliders|⬛|0
html-entities|HTML Entities Encoder|Developer|Encode special characters as HTML entities|&amp;|0
csv-to-excel|CSV to Excel|Excel & Data|Convert CSV files to Excel .xlsx|📗|1
excel-to-csv|Excel to CSV|Excel & Data|Convert Excel sheets to CSV|📗|0
merge-csv|Merge CSV Files|Excel & Data|Combine multiple CSV files into one|🧩|0
split-csv|Split CSV|Excel & Data|Split a big CSV into smaller files|✂️|0
csv-remove-duplicates|Remove Duplicates from CSV|Excel & Data|Delete duplicate rows in CSV data|🧹|0
csv-viewer|CSV Viewer & Editor|Excel & Data|View and edit CSV as a table|📊|0
excel-to-json|Excel to JSON|Excel & Data|Convert Excel sheets to JSON|📗|0
json-to-excel|JSON to Excel|Excel & Data|Convert JSON data to an Excel file|📗|0
resume-builder|Resume Builder|Office & Business|Build a clean resume and download it as PDF|📄|1
invoice-generator|Invoice Generator|Office & Business|Create GST-ready invoices and download as PDF|🧾|1
rent-receipt|Rent Receipt Generator|Office & Business|Generate rent receipts for HRA claims|🏠|1
salary-slip|Salary Slip Generator|Office & Business|Create monthly salary slips as PDF|💼|0
quotation-maker|Quotation Maker|Office & Business|Make price quotations for clients|💬|0
visiting-card|Visiting Card Maker|Office & Business|Design a simple visiting/business card|💳|0
cover-letter|Cover Letter Maker|Office & Business|Write a job cover letter from a template|✉️|0
gst-calculator|GST Calculator|Office & Business|Add or remove GST from any amount|🧾|1
amount-in-words|Amount in Words|Office & Business|Convert numbers to English words (Indian system)|🔤|0
gst-validator|GST Number Validator|Office & Business|Validate GSTIN format and checksum|✅|0
pan-validator|PAN Format Validator|Office & Business|Check PAN card number format|🪪|0
percentage-calculator|Percentage Calculator|Calculators|Percentage of, increase, decrease and difference|%|1
age-calculator|Age Calculator|Calculators|Exact age in years, months and days|🎂|1
date-difference|Date Difference Calculator|Calculators|Days between two dates|📅|0
working-days|Working Days Calculator|Calculators|Count business days between dates|💼|0
discount-calculator|Discount Calculator|Calculators|Sale price and savings from discount percent|🏷️|0
emi-calculator|EMI Calculator|Calculators|Loan EMI, total interest and repayment|🏦|1
sip-calculator|SIP Calculator|Calculators|Mutual fund SIP returns estimator|📈|1
compound-interest|Compound Interest Calculator|Calculators|Growth of savings with compound interest|📈|0
unit-converter|Unit Converter|Calculators|Length, weight, temperature, data and more|📏|1
currency-converter|Currency Converter|Calculators|Convert currencies with live ECB reference rates|💱|1
bmi-calculator|BMI Calculator|Calculators|Body mass index and healthy range|⚖️|0
calorie-calculator|Calorie / BMR Calculator|Calculators|Daily calorie needs by activity level|🔥|0
bill-splitter|Bill Splitter|Calculators|Split a bill fairly among friends|🧾|0
tip-calculator|Tip Calculator|Calculators|Tip amount and per-person total|🪙|0
cgpa-calculator|CGPA / Percentage Calculator|Calculators|Convert CGPA to percentage and back|🎓|1
attendance-calculator|Attendance Calculator|Calculators|Classes needed to reach target attendance|🎓|0
qr-generator|QR Code Generator|Generators|Create QR codes for text and links|🔳|1
wifi-qr|Wi-Fi QR Generator|Generators|QR code guests scan to join your Wi-Fi|📶|0
upi-qr|UPI Payment QR Generator|Generators|Create a UPI payment QR code|💸|1
barcode-generator|Barcode Generator|Generators|Generate CODE128, EAN and other barcodes|🏷️|0
password-generator|Password Generator|Generators|Strong random passwords with options|🔑|1
password-strength|Password Strength Checker|Generators|Check how strong a password is|🛡️|0
username-generator|Username Generator|Generators|Creative username ideas|👤|0
fake-data|Fake Data Generator|Generators|Dummy names, emails and addresses for testing|🎭|0
hashtag-generator|Hashtag Generator|Generators|Hashtags for Instagram and social posts|#️⃣|0
color-palette|Colour Palette Generator|Generators|Random harmonious colour palettes|🎨|0
pomodoro|Pomodoro Timer|Daily & Fun|25-minute focus timer with breaks|🍅|1
stopwatch|Stopwatch|Daily & Fun|Stopwatch with lap times|⏱️|0
countdown-timer|Countdown Timer|Daily & Fun|Set a timer with alarm sound|⏲️|0
todo-list|To-Do List|Daily & Fun|Simple task list saved in your browser|✅|0
notepad|Online Notepad|Daily & Fun|Notes saved automatically in your browser|🗒️|0
timezone-converter|Time Zone Converter|Daily & Fun|Convert meeting times across time zones|🌍|1
world-clock|World Clock|Daily & Fun|Current time in major cities|🌐|0
spin-wheel|Spin the Wheel|Daily & Fun|Random picker wheel for names and choices|🎡|0
coin-flip|Coin Flip|Daily & Fun|Heads or tails, instantly|🪙|0
dice-roller|Dice Roller|Daily & Fun|Roll one or more dice|🎲|0
team-generator|Random Team Generator|Daily & Fun|Split names into random teams|👥|0
random-number|Random Number Generator|Daily & Fun|Random numbers in any range|🎰|0
instagram-resizer|Instagram Photo Resizer|Social Media|Resize photos for Instagram post, story and reel|📷|1
youtube-thumbnail|YouTube Thumbnail Maker|Social Media|Create 1280x720 thumbnails with text|▶️|1
profile-picture-resizer|Profile Picture Resizer|Social Media|Crop profile photos for LinkedIn, WhatsApp and more|👤|0
og-image-generator|Open Graph Image Generator|Social Media|Create social share images for links|🔗|0
""".strip()

tools = []
seen = set()
for line in RAW.splitlines():
    slug, name, cat, desc, icon, pop = [p.strip() for p in line.split("|")]
    assert slug not in seen, slug
    seen.add(slug)
    tools.append({"slug": slug, "name": name, "cat": cat, "desc": desc,
                  "icon": icon, "popular": pop == "1"})

out = pathlib.Path(__file__).resolve().parent.parent / "src" / "registry.json"
out.write_text(json.dumps(tools, ensure_ascii=False, indent=1))
from collections import Counter
print(len(tools), dict(Counter(t["cat"] for t in tools)))
