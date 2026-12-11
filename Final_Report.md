# BYU Campus Map Router Report

## Project Summary
I created a project similar to Google Maps, but specifically for BYU campus. It includes both outdoor and indoor paths through buildings. Users are able to 
search for classrooms and the map will display the fastest route between them. Users can also sign in and save routes to their account.

## Diagrams

### ERD
<img src=campus_map_erd.png width=750px>

### System Design Diagram
<img src=campus_map_design_diagram.png width=750px>

## Demo Video
https://github.com/user-attachments/assets/65fcb2df-0263-407b-8b07-cbb1585d8480

## Key Learnings
- I learned about .geojson files, and how they can be used for displaying shapes and other location data.
- I learned about open source options for displaying maps, as well as editing them to display indoors. Tech I learned about includes MapLibre, OpenFreeMap, OpenMapTiles, OpenStreetMap, and QGIS.
- I learned about the hosting service Render, and how simple and easy it was to set it up with auto-deploy upon Github commits.
- This project was also a good opportunity to learn again many concepts covered earlier in the course, such as SQL queries, Supabase, RLS, etc.

## AI Use
My project does not utilize or integrate with AI. However, I did use AI to help develop it. I began the project by planning it out extensively with AI, it helped me to figure out what my tech stack should be and how I should set things up. I had it develop some of the scripts and such on its own since I've found AI to be really good at scripts. I also used it to help me create the UI. Nearly every time it wrote code I reviewed it to ensure it wasn't writing crap. Something I did completely on my own was draw the indoor maps and paths.

## Why This is Interesting
Many times when I am traveling between two parts of campus, I wonder to myself if I am really taking the fastest path, or if there is a faster way that I do 
not know of. I find the fact that I was able to build software (with AI assistance) that solves that problem fascinating. You would think that it would take a 
long time for the Dijkstra algorithm to run over all of campus' paths, but it actually happens incredibly fast. I also found it interesting how many different 
paths through buildings there are that I never knew about before. Another problem this can solve is when a new semester starts, I find myself looking at where 
my classes are and usually there is at least one that makes me think, "I have no idea where that is." Even without mapping a route, the software can display 
where any classroom is located, provided I included it in the data. One last thing I find interesting is that I was able to do all of this completely for 
free, by taking advantage of open-source software. It reminds me just how much amazing technology is available at no cost online.

## Explanations
My app uses authentication so that users can save planned routes to their account, and no one else can access their itineraries. I was able to achieve this with Supabase's magic link, which allows users to log in using only a confirmation email, no password necessary.

As for other explanations, I did not think much about failover strategy, scaling, performance, concurrency when making this, so I do not feel they are applicable.
