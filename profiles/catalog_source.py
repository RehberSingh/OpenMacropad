"""Authored workflow definitions. Chords marked custom are assignments, not defaults.

Theme rows contain six concrete application commands. Hardware adaptation is in
generate.py. Native chord syntax uses primary (Cmd/Ctrl), ctrl, alt, shift, meta.
"""

APPS = []


def custom(slug, name, category, win, mac, source, editor, themes, platforms=None, notes=''):
    APPS.append(dict(slug=slug, name=name, category=category, win=win, mac=mac,
                     source=source, editor=editor, mode='custom-shortcuts',
                     themes=[(title, commands.split('|')) for title, commands in themes],
                     platforms=platforms or ['windows', 'macos'], notes=notes))


def native(slug, name, category, win, mac, source, commands, themes, platforms=None, notes=''):
    APPS.append(dict(slug=slug, name=name, category=category, win=win, mac=mac,
                     source=source, editor='', mode='native-shortcuts', commands=commands,
                     themes=[(title, ids.split()) for title, ids in themes],
                     platforms=platforms or ['windows', 'macos'], notes=notes))


custom('capture-one', 'Capture One', 'photography', 'CaptureOne.exe', 'com.captureone.captureone',
       'https://support.captureone.com/hc/en-us/articles/360002490637-Keyboard-shortcut-sets', 'Edit > Edit Keyboard Shortcuts', [
    ('Culling', 'Next Image|Previous Image|Rating 1|Rating 5|Color Tag Green|Color Tag Red'),
    ('Adjustment Transfer', 'Copy Adjustments|Apply Adjustments|Reset Adjustments|Auto Adjust|Next Image|Previous Image'),
    ('Cursor Tools', 'Pan|Crop|Rotate|Keystone|Draw Mask|Erase Mask'),
    ('Tethered Review', 'Capture|Next Image|Previous Image|Zoom to Fit|Zoom to 100%|Rating 5'),
    ('Output Preparation', 'Select All|Deselect All|Copy Adjustments|Apply Adjustments|Process|Zoom to Fit'),
], notes='Use the command names shown by your installed shortcut editor; Capture needs a connected supported camera.')

custom('darktable', 'darktable', 'photography', 'darktable.exe', 'org.darktable.darktable',
       'https://docs.darktable.org/usermanual/development/en/preferences-settings/shortcuts/', 'Preferences > Shortcuts', [
    ('Lighttable Culling', 'Switch to lighttable|Next image|Previous image|Rating 1|Rating 5|Reject'),
    ('Darkroom Review', 'Switch to darkroom|Next image|Previous image|Zoom to fit|Zoom to 100%|Toggle fullscreen'),
    ('History Transfer', 'Copy history stack|Paste history stack|Discard history stack|Undo|Redo|Switch to darkroom'),
    ('Selection', 'Select all|Select none|Invert selection|Switch to lighttable|Next image|Previous image'),
    ('Export Preparation', 'Switch to lighttable|Select all|Select none|Rating 5|Export selected images|Toggle fullscreen'),
])

custom('gimp', 'GIMP', 'photography', 'gimp-3.exe', 'org.gimp.gimp',
       'https://docs.gimp.org/3.0/en/gimp-concepts-shortcuts.html', 'Edit > Keyboard Shortcuts', [
    ('Photo Repair', 'Heal|Clone|Crop|Rotate|Undo|Redo'),
    ('Painting', 'Paintbrush|Pencil|Eraser|Smudge|Color Picker|Bucket Fill'),
    ('Selections', 'Rectangle Select|Ellipse Select|Free Select|Fuzzy Select|Select None|Invert Selection'),
    ('Layers', 'New Layer|Duplicate Layer|Merge Down|Layer to Image Size|Raise Layer|Lower Layer'),
    ('Output', 'Save|Save As|Export As|Export|Scale Image|Canvas Size'),
], notes='Windows executable varies by GIMP version; use --app-id when exporting if needed.')

custom('illustrator', 'Adobe Illustrator', 'design', 'Illustrator.exe', 'com.adobe.illustrator',
       'https://helpx.adobe.com/illustrator/using/customizing-keyboard-shortcuts.html', 'Edit > Keyboard Shortcuts', [
    ('Vector Drawing', 'Pen Tool|Pencil Tool|Paintbrush Tool|Selection Tool|Direct Selection Tool|Undo'),
    ('Paths and Shapes', 'Rectangle Tool|Ellipse Tool|Shape Builder Tool|Scissors Tool|Join|Average'),
    ('Typography', 'Type Tool|Character|Paragraph|Create Outlines|Find Font|Area Type Options'),
    ('Objects', 'Group|Ungroup|Bring to Front|Send to Back|Lock Selection|Unlock All'),
    ('Artboards and Output', 'Artboard Tool|Fit Artboard in Window|Fit All in Window|Save|Save As|Export for Screens'),
])

custom('affinity-designer', 'Affinity Designer 2', 'design', 'Designer.exe', 'com.seriflabs.affinitydesigner2',
       'https://affinity.help/designer2/en-US.lproj/pages/Workspace/customizingShortcuts.html', 'Settings > Shortcuts', [
    ('Vector Drawing', 'Pen Tool|Pencil Tool|Vector Brush Tool|Move Tool|Node Tool|Undo'),
    ('Shapes', 'Rectangle Tool|Ellipse Tool|Triangle Tool|Convert to Curves|Add|Subtract'),
    ('Object Layout', 'Group|Ungroup|Duplicate|Move to Front|Move to Back|Select All'),
    ('Text', 'Artistic Text Tool|Frame Text Tool|Bold|Italic|Underline|Convert to Curves'),
    ('Output', 'Save|Save As|Export|Zoom to Fit|Zoom to Selection|Actual Size'),
], notes='Targets Designer 2, not a later unified Affinity application. Check command availability in the selected shortcut category.')

custom('inkscape', 'Inkscape', 'design', 'inkscape.exe', 'org.inkscape.Inkscape',
       'https://inkscape.org/doc/keys.html', 'Preferences > Interface > Keyboard', [
    ('Paths', 'Bezier Tool|Freehand Tool|Node Tool|Object to Path|Stroke to Path|Simplify'),
    ('Shapes', 'Rectangle Tool|Ellipse Tool|Star Tool|Spiral Tool|Union|Difference'),
    ('Text', 'Text Tool|Text and Font|Put on Path|Remove from Path|Object to Path|Duplicate'),
    ('Objects', 'Group|Ungroup|Raise to Top|Lower to Bottom|Fill and Stroke|Align and Distribute'),
    ('Export', 'Save|Save As|Export|Zoom Drawing|Zoom Page|Zoom Selection'),
])

custom('krita', 'Krita', 'design', 'krita.exe', 'org.krita',
       'https://docs.krita.org/en/reference_manual/preferences/shortcut_settings.html', 'Settings > Configure Krita > Keyboard Shortcuts', [
    ('Sketching', 'Freehand Brush Tool|Freehand Path Tool|Line Tool|Undo|Redo|Mirror Canvas'),
    ('Inking', 'Freehand Brush Tool|Bezier Curve Tool|Eraser Mode|Increase Brush Size|Decrease Brush Size|Reset Canvas Rotation'),
    ('Painting', 'Freehand Brush Tool|Color Selector Tool|Fill Tool|Gradient Tool|Swap Foreground and Background Color|Reset Foreground and Background Color'),
    ('Animation', 'Next Frame|Previous Frame|Next Keyframe|Previous Keyframe|Play / Stop|Create Blank Frame'),
    ('Layers and Canvas', 'Insert Paint Layer|Duplicate Layer|Merge with Layer Below|Show Canvas Only|Fit Canvas|Reset Canvas Rotation'),
])

custom('premiere-pro', 'Adobe Premiere Pro', 'video', 'Adobe Premiere Pro.exe', 'com.adobe.PremierePro',
       'https://helpx.adobe.com/premiere/desktop/get-started/keyboard-shortcuts/customize-keyboard-shortcuts.html', 'Edit / Premiere Pro > Keyboard Shortcuts', [
    ('Assembly', 'Selection Tool|Razor Tool|Mark In|Mark Out|Insert|Overwrite'),
    ('Trimming', 'Ripple Edit Tool|Rolling Edit Tool|Slip Tool|Slide Tool|Add Edit|Ripple Delete'),
    ('Color Review', 'Lumetri Color|Effect Controls|Toggle Comparison View|Play-Stop Toggle|Step Forward|Step Back'),
    ('Audio Editing', 'Audio Gain|Audio Clip Mixer|Audio Track Mixer|Apply Audio Transition|Play-Stop Toggle|Add Marker'),
    ('Delivery', 'Export Media|Save|Save As|Mark In|Mark Out|Clear In and Out'),
])

custom('davinci-resolve', 'DaVinci Resolve', 'video', 'Resolve.exe', 'com.blackmagic-design.DaVinciResolve',
       'https://www.blackmagicdesign.com/support/family/davinci-resolve-and-fusion', 'DaVinci Resolve > Keyboard Customization', [
    ('Assembly', 'Selection Mode|Blade Edit Mode|Mark In|Mark Out|Insert Clip|Overwrite Clip'),
    ('Trimming', 'Trim Edit Mode|Dynamic Trim Mode|Split Clip|Ripple Delete|Previous Edit|Next Edit'),
    ('Color Review', 'Color Page|Grab Still|Play Reverse|Stop|Play Forward|Bypass Color Grades and Fusion Effects'),
    ('Fairlight Editing', 'Fairlight Page|Play Reverse|Stop|Play Forward|Add Marker|Split Clip'),
    ('Delivery', 'Deliver Page|Save Project|Mark In|Mark Out|Clear In and Out|Workspace Full Screen'),
], notes='Use the exact equivalent command in the installed Resolve version; no grading-slider API is assumed.')

custom('after-effects', 'Adobe After Effects', 'video', 'AfterFX.exe', 'com.adobe.AfterEffects',
       'https://helpx.adobe.com/after-effects/using/keyboard-shortcuts-reference.html', 'Edit > Keyboard Shortcuts', [
    ('Timeline', 'Go to Next Keyframe|Go to Previous Keyframe|Set Work Area Start|Set Work Area End|Split Layer|Duplicate'),
    ('Motion Design', 'New Solid|New Null Object|New Shape Layer|New Text Layer|Easy Ease|Graph Editor'),
    ('Compositing', 'Pre-compose|New Adjustment Layer|Effect Controls|Composition Settings|Duplicate|Undo'),
    ('Masks', 'Pen Tool|Selection Tool|Rectangle Tool|Ellipse Tool|Free Transform Points|Undo'),
    ('Preview and Render', 'Preview|Purge All Memory and Disk Cache|Add to Render Queue|Save|Save As|Composition Settings'),
])

custom('final-cut-pro', 'Final Cut Pro', 'video', '', 'com.apple.FinalCut',
       'https://support.apple.com/guide/final-cut-pro/view-and-change-keyboard-shortcuts-ver90ba5929/mac', 'Final Cut Pro > Commands > Customize', [
    ('Assembly', 'Select Tool|Blade Tool|Set Range Start|Set Range End|Append to Storyline|Insert'),
    ('Trimming', 'Trim Tool|Position Tool|Blade|Trim Start|Trim End|Replace'),
    ('Multicam', 'Show Angle Viewer|Cut and Switch to Viewer Angle 1|Cut and Switch to Viewer Angle 2|Cut and Switch to Viewer Angle 3|Cut and Switch to Viewer Angle 4|Play/Pause'),
    ('Inspection', 'Show Inspector|Show Video Scopes|Show Audio Meters|Add Marker|Play/Pause|Match Frame'),
    ('Delivery', 'Share Default Destination|Project Properties|Set Range Start|Set Range End|Clear Selected Ranges|Show Background Tasks'),
], platforms=['macos'])

custom('kdenlive', 'Kdenlive', 'video', 'kdenlive.exe', 'org.kde.kdenlive',
       'https://docs.kdenlive.org/en/user_interface/shortcuts.html', 'Settings > Configure Keyboard Shortcuts', [
    ('Assembly', 'Selection Tool|Razor Tool|Set Zone In|Set Zone Out|Insert Clip Zone in Timeline|Overwrite Clip Zone in Timeline'),
    ('Trimming', 'Cut Clip|Extract Clip|Lift Clip|Spacer Tool|Go to Next Snap Point|Go to Previous Snap Point'),
    ('Effects', 'Add Keyframe|Go to Next Keyframe|Go to Previous Keyframe|Copy|Paste Effects|Undo'),
    ('Playback', 'Play|Pause|Play Zone|Seek Forward|Seek Backward|Add Marker'),
    ('Render', 'Render|Save|Save As|Set Zone In|Set Zone Out|Project Settings'),
], platforms=['windows'])

custom('blender', 'Blender', '3d', 'blender.exe', 'org.blenderfoundation.blender',
       'https://docs.blender.org/manual/en/latest/editors/preferences/keymap.html', 'Preferences > Keymap (appropriate editor context)', [
    ('Modeling', 'Extrude Region|Inset Faces|Bevel|Loop Cut and Slide|Merge|Subdivide'),
    ('Sculpting', 'Draw Brush|Smooth Brush|Grab Brush|Inflate Brush|Clay Strips Brush|Toggle Dyntopo'),
    ('UV Editing', 'Unwrap|Smart UV Project|Pack Islands|Average Islands Scale|Mark Seam|Clear Seam'),
    ('Animation', 'Insert Keyframe|Delete Keyframe|Next Keyframe|Previous Keyframe|Play Animation|Toggle Auto Keying'),
    ('Rendering', 'Render Image|Render Animation|View Render|Toggle Rendered Shading|Toggle Material Preview|Toggle Overlays'),
], notes='Bindings are context-specific. Configure the matching editor/mode; operators and brush assets vary between Blender versions.')

custom('maya', 'Autodesk Maya', '3d', 'maya.exe', 'com.autodesk.Maya',
       'https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Customizing/files/GUID-36D24C0F-19E4-411E-8CA9-DB7B64C3E6EA.htm', 'Windows > Settings/Preferences > Hotkey Editor', [
    ('Modeling', 'Move Tool|Rotate Tool|Scale Tool|Extrude|Bevel|Multi-Cut'),
    ('UV Editing', 'UV Editor|Planar Mapping|Automatic Mapping|Unfold|Layout UVs|Cut UV Edges'),
    ('Rigging', 'Create Joints|Insert Joints|Mirror Joints|Orient Joint|Bind Skin|Paint Skin Weights Tool'),
    ('Animation', 'Set Key|Go to Next Key|Go to Previous Key|Play Forward|Stop|Graph Editor'),
    ('Scene Review', 'Frame Selected|Frame All|Wireframe|Shaded|Textured|Render View'),
])

custom('cinema-4d', 'Cinema 4D', '3d', 'Cinema 4D.exe', 'net.maxon.cinema4d',
       'https://help.maxon.net/c4d/2026/en-us/Content/html/Shortcuts.html', 'Window > Customization > Customize Commands', [
    ('Modeling', 'Move|Scale|Rotate|Extrude|Inner Extrude|Bevel'),
    ('Objects', 'Make Editable|Group Objects|Connect Objects|Current State to Object|Select Children|Select Parent'),
    ('Materials', 'Material Manager|Texture Mode|Texture Axis|Render Active View|Render Region|Render Settings'),
    ('Animation', 'Record Active Objects|Go to Next Key|Go to Previous Key|Play Forwards|Go to Start|Go to End'),
    ('Viewport', 'Frame Selected Elements|Frame All|Perspective View|Top View|Front View|Right View'),
])

custom('houdini', 'Houdini', '3d', 'houdini.exe', 'com.sidefx.Houdini',
       'https://www.sidefx.com/docs/houdini/basics/hotkeys.html', 'Edit > Hotkeys', [
    ('Network Navigation', 'Jump Up|Jump Down|Frame Selected|Frame All|Layout All|Toggle Display Flag'),
    ('Selection and Transform', 'Select|Translate|Rotate|Scale|Handle Tool|View Tool'),
    ('Playback', 'Play Forward|Play Backward|Stop|Next Frame|Previous Frame|First Frame'),
    ('Node Editing', 'Copy|Paste|Duplicate|Delete|Undo|Redo'),
    ('Review', 'Perspective View|Top View|Front View|Right View|Frame Selected|Frame All'),
], notes='Hotkeys must be assigned in the intended network or scene-view context; identically named commands may exist in multiple contexts.')

custom('zbrush', 'ZBrush', '3d', 'ZBrush.exe', 'com.pixologic.ZBrush',
       'https://help.maxon.net/zbr/en-us/Content/html/user-guide/customizing-zbrush/hotkeys/hotkeys.html', 'Ctrl+Alt-click an assignable interface command, then press its supplied chord', [
    ('Sculpting', 'Standard Brush|Clay Buildup Brush|Move Brush|Inflate Brush|Dam Standard Brush|Trim Dynamic Brush'),
    ('Stroke Setup', 'Dots Stroke|FreeHand Stroke|DragRect Stroke|LazyMouse|ZAdd|ZSub'),
    ('Masking', 'Clear Mask|Invert Mask|Blur Mask|Sharpen Mask|View Mask|Mask By Cavity'),
    ('SubTools', 'Select Next SubTool|Select Previous SubTool|Duplicate SubTool|Solo|Frame|Transparency'),
    ('Presentation', 'Perspective|Floor|PolyFrame|Frame|Best Preview Render|QuickSave'),
], notes='Exact assignable controls vary by release; resolve any rejected chord in both the app and package before enabling it.')

custom('kicad', 'KiCad', 'cad', 'pcbnew.exe', 'org.kicad.kicad',
       'https://docs.kicad.org/9.0/en/pcbnew/pcbnew.html', 'Preferences > Preferences > Hotkeys (Schematic Editor and PCB Editor separately)', [
    ('Schematic Capture', 'Place Symbol|Draw Wire|Place Net Label|Place Global Label|Place Junction|Place No Connect Flag'),
    ('PCB Placement', 'Move|Rotate Counterclockwise|Flip|Edit Properties|Duplicate|Align to Grid'),
    ('Routing', 'Route Single Track|Route Differential Pair|Place Through Via|Drag Track Keep Slope|Break Track|Switch Track Posture'),
    ('Inspection', 'Zoom In|Zoom Out|Zoom to Objects|Highlight Net|Clear Net Highlight|Inspect Design Rules'),
    ('Fabrication Preparation', 'Save|Board Setup|Plot|Generate Drill Files|3D Viewer|Update PCB from Schematic'),
], notes='Schematic profiles match eeschema.exe on Windows. KiCad child-process/bundle IDs vary; export with --app-id if auto-follow fails. Assign commands only in the named editor.')

custom('fusion', 'Autodesk Fusion', 'cad', 'Fusion360.exe', 'com.autodesk.fusion360',
       'https://help.autodesk.com/view/fusion360/ENU/', 'Command menu > More > Change Keyboard Shortcut', [
    ('Sketching', 'Line|Rectangle|Circle|Arc|Trim|Sketch Dimension'),
    ('Solid Modeling', 'Extrude|Revolve|Fillet|Chamfer|Shell|Press Pull'),
    ('Assemblies', 'Joint|As-Built Joint|Rigid Group|Move/Copy|Align|New Component'),
    ('Inspection', 'Measure|Section Analysis|Interference|Physical Material|Appearance|Change Parameters'),
    ('Surface Work', 'Patch|Stitch|Unstitch|Offset Surface|Thicken|Split Body'),
], notes='Assign only commands exposed by your workspace and license. If Fusion rejects a supplied multi-modifier chord, rebind it in both places.')

custom('freecad', 'FreeCAD', 'cad', 'FreeCAD.exe', 'org.freecad.FreeCAD',
       'https://www.freecad.org/manual/a-freecad-manual.pdf', 'Tools > Customize > Keyboard', [
    ('Sketcher', 'Create Sketch|Create Line|Create Rectangle|Create Circle|Constrain Coincident|Constrain Distance'),
    ('Part Design', 'Pad|Pocket|Additive Loft|Subtractive Loft|Fillet|Chamfer'),
    ('Part Operations', 'Union|Cut|Intersection|Refine Shape|Mirror|Extrude'),
    ('TechDraw', 'Insert Default Page|Insert View|Insert Projection Group|Insert Section View|Insert Length Dimension|Export Page as PDF'),
    ('Inspection', 'Fit All|Axonometric View|Top View|Front View|Right View|Check Geometry'),
], notes='Load the relevant workbench before assigning its commands.')

custom('autocad', 'AutoCAD', 'cad', 'acad.exe', 'com.autodesk.AutoCAD',
       'https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-MAC-Customization/files/GUID-A14AAC99-BF1F-422B-A546-606C3CEC00C8.htm', 'Customize User Interface > Keyboard Shortcuts (Windows), Customize > Shortcuts (macOS)', [
    ('Drafting', 'LINE|PLINE|CIRCLE|ARC|RECTANG|HATCH'),
    ('Modify', 'MOVE|COPY|ROTATE|SCALE|TRIM|EXTEND'),
    ('Layers', 'LAYER|LAYISO|LAYUNISO|LAYOFF|LAYON|MATCHPROP'),
    ('Annotation', 'MTEXT|DIMLINEAR|DIMALIGNED|MLEADER|STYLE|DIMSTYLE'),
    ('Output', 'QSAVE|SAVEAS|PLOT|PAGESETUP|ZOOM|REGEN'),
], notes='Use command macros that cancel the current command before starting the named command where appropriate.')

custom('solidworks', 'SOLIDWORKS', 'cad', 'SLDWORKS.exe', '',
       'https://help.solidworks.com/2020/english/SolidWorks/sldworks/hidd_customize_keyboard.htm', 'Tools > Customize > Keyboard', [
    ('Sketching', 'Line|Circle|Corner Rectangle|Smart Dimension|Trim Entities|Convert Entities'),
    ('Parts', 'Extruded Boss/Base|Extruded Cut|Revolved Boss/Base|Fillet|Chamfer|Shell'),
    ('Assemblies', 'Insert Components|Mate|Move Component|Rotate Component|Exploded View|Interference Detection'),
    ('Drawings', 'Model View|Projected View|Section View|Detail View|Smart Dimension|Note'),
    ('Review', 'Zoom to Fit|Isometric|Normal To|Section View|Measure|Rebuild'),
], platforms=['windows'])

custom('logic-pro', 'Logic Pro', 'audio', '', 'com.apple.logic10',
       'https://support.apple.com/guide/logicpro/key-commands-overview-lgcp4a98b4a5/mac', 'Logic Pro > Key Commands > Edit', [
    ('Recording', 'Record|Stop|Play|Toggle Metronome|Toggle Count-in|Toggle Cycle Mode'),
    ('Arrangement', 'Split Regions/Events at Playhead|Join Regions/Notes|Repeat Regions/Events|Set Locators by Regions/Events/Marquee|Go to Beginning|Save'),
    ('MIDI Editing', 'Open Piano Roll|Quantize Selected Events|Note Up a Semitone|Note Down a Semitone|Note Up an Octave|Note Down an Octave'),
    ('Mixing', 'Show/Hide Mixer|Solo|Mute|Select Next Track|Select Previous Track|Toggle Automation'),
    ('Output', 'Bounce Project or Section|Save|Save As|Set Locators by Regions/Events/Marquee|Toggle Cycle Mode|Stop'),
], platforms=['macos'])

custom('reaper', 'REAPER', 'audio', 'reaper.exe', 'com.cockos.reaper',
       'https://www.reaper.fm/userguide.php', 'Actions > Show action list > Add shortcut', [
    ('Recording', 'Transport: Record|Transport: Stop|Transport: Play|Options: Toggle metronome|Transport: Toggle repeat|Track: Toggle record arm for selected tracks'),
    ('Editing', 'Item: Split items at edit cursor|Item: Glue items|Item: Trim items to selected area|Item: Select all items|Edit: Undo|Edit: Redo'),
    ('MIDI Editing', 'Edit: Open items in built-in MIDI editor|Edit: Quantize events|Edit: Move notes up one semitone|Edit: Move notes down one semitone|Edit: Move notes up one octave|Edit: Move notes down one octave'),
    ('Mixing', 'View: Toggle mixer visible|Track: Toggle mute for selected tracks|Track: Toggle solo for selected tracks|Track: Go to next track|Track: Go to previous track|Track: Insert new track'),
    ('Render', 'File: Render project to disk|File: Save project|File: Save project as|Markers: Insert marker at current position|Transport: Go to start of project|Transport: Stop'),
], notes='MIDI editor actions belong in the MIDI Editor action section; other commands belong in Main.')

custom('audacity', 'Audacity', 'audio', 'Audacity.exe', 'org.audacityteam.audacity',
       'https://manual.audacityteam.org/man/keyboard_preferences.html', 'Preferences > Keyboard', [
    ('Recording', 'Record|Stop|Play/Stop|Pause|Skip to Start|Skip to End'),
    ('Cleanup', 'Noise Reduction|Normalize|Compressor|High-Pass Filter|Fade In|Fade Out'),
    ('Dialogue', 'Split|Split Delete|Silence Audio|Trim Audio|Undo|Redo'),
    ('Navigation', 'Zoom In|Zoom Out|Fit Selection|Fit Project|Skip to Start|Skip to End'),
    ('Output Preparation', 'Export Audio|Select All|Normalize|Fade In|Fade Out|Fit Project'),
])

for slug, name, win, mac, source in [
    ('obs-studio', 'OBS Studio', 'obs64.exe', 'com.obsproject.obs-studio', 'https://obsproject.com/kb/settings-guide'),
    ('streamlabs', 'Streamlabs Desktop', 'Streamlabs Desktop.exe', 'com.streamlabs.slobs', 'https://support.streamlabs.com/hc/en-us/articles/4413170379675-How-to-Set-up-Hotkeys-in-Streamlabs-Desktop'),
]:
    custom(slug, name, 'streaming', win, mac, source, 'Settings > Hotkeys', [
        ('Scenes', 'Switch to scene: Intro|Switch to scene: Camera|Switch to scene: Screen|Switch to scene: Break|Switch to scene: Outro|Transition'),
        ('Audio', 'Mute Mic/Aux|Unmute Mic/Aux|Mute Desktop Audio|Unmute Desktop Audio|Mute source: Music|Unmute source: Music'),
        ('Recording', 'Start Recording|Stop Recording|Pause Recording|Unpause Recording|Start Replay Buffer|Save Replay'),
        ('Live Production', 'Switch to scene: Intro|Switch to scene: Camera|Switch to scene: Screen|Switch to scene: Break|Switch to scene: Outro|Save Replay'),
        ('Sources', 'Show source: Camera|Hide source: Camera|Show source: Screen|Hide source: Screen|Show source: Overlay|Hide source: Overlay'),
    ], notes='Create the named scenes/sources or substitute your existing names. Enable replay buffer before using its controls. Recording actions change recording state; these profiles deliberately omit starting a public stream.')

custom('intellij-idea', 'IntelliJ IDEA', 'development', 'idea64.exe', 'com.jetbrains.intellij',
       'https://www.jetbrains.com/help/idea/configuring-keyboard-and-mouse-shortcuts.html', 'Settings > Keymap', [
    ('Navigation', 'Search Everywhere|Go to Class|Go to File|Go to Declaration or Usages|Recent Files|Navigate Back'),
    ('Refactoring', 'Rename|Extract Method|Introduce Variable|Reformat Code|Optimize Imports|Comment with Line Comment'),
    ('Debugging', 'Debug|Resume Program|Step Over|Step Into|Step Out|Toggle Line Breakpoint'),
    ('Build and Run', 'Build Project|Rebuild Project|Run|Rerun|Stop|Run Anything'),
    ('Version Control', 'Commit|Update Project|Push|Show Diff|Show History|Annotate'),
], notes='Bundle ID differs for Community/Ultimate editions; use --app-id where needed.')

custom('visual-studio', 'Visual Studio', 'development', 'devenv.exe', '',
       'https://learn.microsoft.com/en-us/visualstudio/ide/identifying-and-customizing-keyboard-shortcuts-in-visual-studio', 'Tools > Options > Environment > Keyboard', [
    ('Navigation', 'Edit.GoToAll|Edit.GoToDefinition|Edit.FindAllReferences|View.SolutionExplorer|View.NavigateBackward|View.NavigateForward'),
    ('Refactoring', 'Refactor.Rename|Refactor.ExtractMethod|Edit.FormatDocument|Edit.CommentSelection|Edit.UncommentSelection|Edit.QuickActions'),
    ('Debugging', 'Debug.Start|Debug.StopDebugging|Debug.StepOver|Debug.StepInto|Debug.StepOut|Debug.ToggleBreakpoint'),
    ('Build and Test', 'Build.BuildSolution|Build.RebuildSolution|Build.CleanSolution|TestExplorer.RunAllTests|TestExplorer.ShowTestExplorer|View.ErrorList'),
    ('Windows', 'View.Output|View.Terminal|View.ErrorList|View.SolutionExplorer|View.PropertiesWindow|Window.CloseDocumentWindow'),
], platforms=['windows'])

custom('unity', 'Unity', 'development', 'Unity.exe', 'com.unity3d.UnityEditor5.x',
       'https://docs.unity3d.com/Manual/ShortcutsManager.html', 'Edit > Shortcuts', [
    ('Scene Editing', 'Tools/Move|Tools/Rotate|Tools/Scale|Tools/Rect|Tools/Transform|Scene View/Frame Selected'),
    ('Objects', 'GameObject/Create Empty|Edit/Duplicate|Edit/Copy|Edit/Paste|Edit/Undo|Edit/Redo'),
    ('Play and Debug', 'Main Menu/Edit/Play|Main Menu/Edit/Pause|Main Menu/Edit/Step|Window/General/Console|Window/General/Game|Window/General/Scene'),
    ('Animation Workspace', 'Window/Animation/Animation|Window/Animation/Animator|Window/General/Inspector|Window/General/Hierarchy|Edit/Duplicate|Edit/Undo'),
    ('Project Workflow', 'File/Save|File/Save Project|File/Build Settings|Assets/Refresh|Window/General/Project|Window/General/Console'),
], notes='Shortcut command paths change between Unity releases. Select the matching command in the installed editor; no play-mode input mappings are installed.')

custom('unreal-engine', 'Unreal Engine', 'development', 'UnrealEditor.exe', 'com.epicgames.UnrealEditor',
       'https://dev.epicgames.com/documentation/en-us/unreal-engine/customizing-keyboard-shortcuts-in-unreal-engine', 'Editor Preferences > Keyboard Shortcuts', [
    ('Level Editing', 'Translate Mode|Rotate Mode|Scale Mode|Focus Selected|Duplicate|Snap to Floor'),
    ('Blueprints', 'Compile|Find in Blueprint|Find in Blueprints|Add Comment|Zoom to Fit|Straighten Connections'),
    ('Sequencer', 'Play|Pause|Step Forward|Step Backward|Set Key|Toggle Auto Key'),
    ('Materials', 'Apply|Find in Material|Add Comment|Zoom to Fit|Clean Unused Expressions|Preview Selected Node'),
    ('Play and Save', 'Play|Stop|Pause|Resume|Save All|Open Level Blueprint'),
], notes='Set shortcuts in their matching Level Editor, Blueprint, Material, or Sequencer context.')

custom('obsidian', 'Obsidian', 'productivity', 'Obsidian.exe', 'md.obsidian',
       'https://help.obsidian.md/hotkeys', 'Settings > Hotkeys', [
    ('Writing', 'Create new note|Toggle bold|Toggle italics|Insert link|Toggle bullet list|Toggle checkbox status'),
    ('Linking', 'Open quick switcher|Open backlinks|Open outgoing links|Open local graph|Navigate back|Navigate forward'),
    ('Search', 'Search in all files|Search current file|Open command palette|Open quick switcher|Open file explorer|Open tags view'),
    ('Daily Notes', 'Open today’s daily note|Open previous daily note|Open next daily note|Insert template|Create new note|Open command palette'),
    ('Workspace', 'Toggle left sidebar|Toggle right sidebar|Split right|Split down|Toggle reading view|Close current tab'),
], notes='Daily Notes and Templates themes require the corresponding built-in core plugins to be enabled.')


def commands(rows):
    """id | label | Windows chord | optional different macOS chord."""
    result = {}
    for row in rows.strip().splitlines():
        parts = [s.strip() for s in row.split('|')]
        ident, label, chord = parts[:3]
        result[ident] = dict(label=label, windows=chord, macos=parts[3] if len(parts) > 3 else chord)
    return result


native('photoshop', 'Adobe Photoshop', 'photography', 'Photoshop.exe', 'com.adobe.Photoshop',
       'https://helpx.adobe.com/photoshop/using/default-keyboard-shortcuts.html', commands('''
brush|Brush tool|b
heal|Healing tool group|j
clone|Clone Stamp tool|s
crop|Crop tool|c
small|Smaller brush|[
large|Larger brush|]
erase|Eraser tool|e
swap|Swap foreground/background|x
colors|Reset foreground/background|d
lasso|Lasso tool|l
marquee|Marquee tool|m
deselect|Deselect|primary+ d
invert|Invert selection|primary+shift+i
all|Select all|primary+a
mask|Toggle Quick Mask|q
layer|New layer dialog|primary+shift+n
duplicate|Layer via copy|primary+j
transform|Free transform|primary+t
move|Move tool|v
save|Save|primary+s
saveas|Save As dialog|primary+shift+s
export|Save for Web dialog|primary+alt+shift+s
fit|Fit on screen|primary+0
actual|Actual pixels|primary+1
undo|Undo|primary+z
redo|Redo|primary+shift+z
'''), [
    ('Retouching', 'heal clone crop brush small large'),
    ('Digital Painting', 'brush erase small large swap colors'),
    ('Selections and Masks', 'lasso marquee deselect invert all mask'),
    ('Layers and Compositing', 'layer duplicate transform move undo redo'),
    ('Save and Review', 'save saveas export fit actual crop'),
], notes='Default Photoshop keyboard preset; tool-group keys select the active tool in that group. Export opens a dialog and does not perform a batch export.')

native('lightroom-classic', 'Adobe Lightroom Classic', 'photography', 'Lightroom.exe', 'com.adobe.LightroomClassicCC7',
       'https://helpx.adobe.com/lightroom-classic/desktop/introduction-to-lightroom-classic/keyboard-shortcuts.html', commands('''
grid|Library Grid|g
loupe|Library Loupe|e
develop|Develop module|d
pick|Flag picked|p
reject|Flag rejected|x
unflag|Remove flag|u
one|One star|1
five|Five stars|5
red|Red label|6
green|Green label|8
compare|Compare view|c
survey|Survey view|n
before|Before/after|\\
crop|Crop overlay|r
mask|Masking|shift+w
spot|Remove tool|q
lights|Cycle Lights Out|l
panels|Toggle side panels|Tab
next|Next image|ArrowRight
prev|Previous image|ArrowLeft
copy|Copy Develop settings dialog|primary+shift+c
paste|Paste Develop settings|primary+shift+v
export|Export dialog|primary+shift+e
import|Import dialog|primary+shift+i
'''), [
    ('Culling and Flags', 'grid loupe pick reject unflag next'),
    ('Ratings and Labels', 'one five red green prev next'),
    ('Develop Tool Access', 'develop crop mask spot before panels'),
    ('Comparison', 'compare survey loupe before lights panels'),
    ('Transfer and Export', 'copy paste export import prev next'),
], notes='Lightroom Classic only. No direct exposure/color slider bindings. Verify the installed bundle ID with the app picker; IDs differ across releases.')

native('figma', 'Figma', 'design', 'Figma.exe', 'com.figma.Desktop',
       'https://help.figma.com/hc/en-us/articles/360040328653-Use-Figma-products-with-a-keyboard', commands('''
frame|Frame tool|f
rect|Rectangle tool|r
ellipse|Ellipse tool|o
text|Text tool|t
move|Move tool|v
pen|Pen tool|p
layout|Add auto layout|shift+a
component|Create component|primary+alt+k
group|Group|primary+g
ungroup|Ungroup|primary+shift+g
duplicate|Duplicate|primary+d
search|Quick actions|primary+/
comment|Comment tool|c
fit|Zoom to fit|shift+1
selection|Zoom to selection|shift+2
actual|Zoom 100%|shift+0
resources|Resources|shift+i
outline|Outlines|primary+shift+3
copy|Copy|primary+c
paste|Paste|primary+v
'''), [
    ('UI Layout', 'frame rect ellipse text layout move'),
    ('Components', 'component duplicate group ungroup resources layout'),
    ('Vector Details', 'pen rect ellipse move outline selection'),
    ('Design System Editing', 'resources component layout text copy paste'),
    ('Review', 'comment fit selection actual outline search'),
], notes='Figma desktop, English keyboard layout. No prototype connection automation is claimed.')

native('ableton-live', 'Ableton Live', 'audio', 'Ableton Live 12 Suite.exe', 'com.ableton.live',
       'https://www.ableton.com/en/manual/live-keyboard-shortcuts/', commands('''
play|Play/stop|Space
record|Record|F9
metro|Toggle metronome|o
view|Session/Arrangement|Tab
device|Device/Clip view|shift+Tab
back|Back to Arrangement|F10
split|Split|primary+e
duplicate|Duplicate|primary+d
loop|Loop selection|primary+l
rename|Rename|primary+r
quantize|Quantize|primary+u
draw|Draw mode|b
octup|Notes up octave / fine value up|shift+ArrowUp
octdown|Notes down octave / fine value down|shift+ArrowDown
up|Selected value/note up|ArrowUp
down|Selected value/note down|ArrowDown
mixer|Show/hide mixer|primary+alt+m
browser|Show/hide browser|primary+alt+b
auto|Automation mode|a
export|Export Audio/Video|primary+shift+r
'''), [
    ('Session Performance', 'play record metro view back device'),
    ('Arrangement', 'split duplicate loop rename play back'),
    ('MIDI Editing', 'quantize draw up down octup octdown'),
    ('Mix Workspace', 'mixer browser device up down play'),
    ('Automation and Output', 'auto loop record device export play'),
], notes='Live 12. Disable Computer MIDI Keyboard for single-letter commands. Windows executable varies by version/edition. Up/down act on the focused selection, not an independently addressed parameter.')

native('fl-studio', 'FL Studio', 'audio', 'FL64.exe', 'com.image-line.flstudio',
       'https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/basics_shortcuts.htm', commands('''
play|Play/stop|Space
record|Toggle recording|r
channel|Channel Rack|F6
piano|Piano Roll|F7
playlist|Playlist|F5
mixer|Mixer|F9
browser|Browser|alt+F8
quantize|Quantize dialog|alt+q
all|Select all|primary+a
copy|Copy|primary+c
paste|Paste|primary+v
paint|Paint tool|b
draw|Draw tool|p
slice|Slice tool|c
select|Select tool|e
slip|Slip tool|s
save|Save|primary+s
saveas|Save As|primary+shift+s
export|Export WAV|primary+r
undo|Undo/redo last edit|primary+z
'''), [
    ('Channel Rack', 'channel piano playlist mixer play record'),
    ('Piano Roll', 'piano quantize all copy paste play'),
    ('Playlist Tools', 'playlist paint draw slice select slip'),
    ('Mix Workspace', 'mixer channel browser playlist play record'),
    ('Output', 'save saveas export undo playlist play'),
], platforms=['windows'], notes='Windows default shortcuts; disable Typing Keyboard to Piano for letter shortcuts. Piano-roll commands require Piano Roll focus.')

native('discord', 'Discord', 'streaming', 'Discord.exe', 'com.hnc.Discord',
       'https://support.discord.com/hc/en-us/articles/225977308-Using-Discord-s-Keyboard-Shortcuts', commands('''
mute|Toggle mute|primary+shift+m
deafen|Toggle deafen|primary+shift+d
next|Next channel|alt+ArrowDown
prev|Previous channel|alt+ArrowUp
unext|Next unread channel|alt+shift+ArrowDown
uprev|Previous unread channel|alt+shift+ArrowUp
quick|Quick switcher|primary+k
search|Search current channel|primary+f
pins|Toggle pinned messages|primary+p
members|Toggle members list|primary+u
mark|Mark channel read|Escape
help|Keyboard shortcut help|primary+/
'''), [
    ('Voice and Navigation', 'mute deafen quick next prev help'),
    ('Channel Navigation', 'next prev unext uprev quick mark'),
    ('Message Review', 'search pins members mark next prev'),
    ('Unread Triage', 'unext uprev mark quick search pins'),
    ('Community Browsing', 'members pins search quick next prev'),
], notes='Desktop Discord only; shortcuts act in Discord. No moderation API, screen-share automation, or message sending is included.')

native('spotify', 'Spotify', 'streaming', 'Spotify.exe', 'com.spotify.client',
       'https://support.spotify.com/us/article/Keyboard-shortcuts/', commands('''
play|Play/pause|Space
next|Next track|primary+ArrowRight
prev|Previous track|primary+ArrowLeft
shuffle|Toggle shuffle|primary+s|alt+s
repeat|Cycle repeat|primary+r|alt+r
search|Search|primary+k
up|Volume up|primary+ArrowUp
down|Volume down|primary+ArrowDown
back|Navigate back|alt+ArrowLeft|primary+alt+ArrowLeft
forward|Navigate forward|alt+ArrowRight|primary+alt+ArrowRight
help|Shortcut help|primary+/
filter|Filter current list|primary+f
'''), [
    ('Playback', 'play next prev shuffle repeat help'),
    ('Listening Controls', 'play up down next prev repeat'),
    ('Library Navigation', 'search filter back forward play help'),
    ('Discovery', 'search back forward next prev shuffle'),
    ('Focused Listening', 'repeat shuffle up down play search'),
], notes='Desktop Spotify shortcuts may change; inspect Ctrl/Cmd+/ before use. No queue-management API is assumed.')

native('vlc', 'VLC', 'streaming', 'vlc.exe', 'org.videolan.vlc',
       'https://docs.videolan.me/vlc-user/desktop/3.0/en/basic/hotkeys.html', commands('''
play|Play/pause|Space
next|Next item|n
prev|Previous item|p
stop|Stop|s
full|Fullscreen|f
mute|Mute|m
shortf|Very short jump forward|shift+ArrowRight
shortb|Very short jump backward|shift+ArrowLeft
longf|Medium jump forward|primary+ArrowRight
longb|Medium jump backward|primary+ArrowLeft
frame|Next frame|e
time|Go to time|primary+t
sub|Next subtitle track|v
subearly|Decrease subtitle delay|g
sublate|Increase subtitle delay|h
audio|Next audio track|b
audioearly|Decrease audio delay|j
audiolate|Increase audio delay|k
list|Playlist|primary+l
open|Open file|primary+o
'''), [
    ('Playback', 'play stop next prev full mute'),
    ('Seeking', 'shortb shortf longb longf frame time'),
    ('Subtitles', 'sub subearly sublate play shortb shortf'),
    ('Audio Sync', 'audio audioearly audiolate mute play stop'),
    ('Playlist', 'list open next prev play full'),
], platforms=['windows'], notes='Windows VLC 3 default keys; macOS VLC has a different keymap and is deliberately not advertised here.')

native('vscode', 'Visual Studio Code', 'development', 'Code.exe', 'com.microsoft.VSCode',
       'https://code.visualstudio.com/docs/reference/default-keybindings', commands('''
palette|Command palette|primary+shift+p
file|Quick open|primary+p
definition|Go to definition|F12
back|Navigate back|alt+ArrowLeft|ctrl+-
search|Find in files|primary+shift+f
symbol|Go to symbol|primary+shift+o
rename|Rename symbol|F2
format|Format document|shift+alt+f|shift+alt+f
comment|Toggle line comment|primary+/
duplicate|Copy line down|shift+alt+ArrowDown
action|Quick fix|primary+.
debug|Start/continue debugging|F5
stop|Stop debugging|shift+F5
over|Step over|F10
into|Step into|F11
out|Step out|shift+F11
break|Toggle breakpoint|F9
git|Source Control view|ctrl+shift+g|ctrl+shift+g
terminal|Toggle terminal|ctrl+`
build|Run build task|primary+shift+b
problems|Problems panel|primary+shift+m
save|Save|primary+s
'''), [
    ('Navigation', 'palette file definition back search symbol'),
    ('Editing', 'rename format comment duplicate action save'),
    ('Debugging', 'debug stop over into out break'),
    ('Git Review', 'git search file back palette save'),
    ('Terminal and Tasks', 'terminal build problems palette save debug'),
], notes='Default keymap; extensions can override commands. Git profile opens review tools and does not commit or push.')

native('excel', 'Microsoft Excel', 'productivity', 'EXCEL.EXE', '',
       'https://support.microsoft.com/en-us/accessibility/excel/keyboard-shortcuts-in-excel', commands('''
edit|Edit active cell|F2
goto|Go To dialog|ctrl+g
nextsheet|Next sheet|ctrl+PageDown
prevsheet|Previous sheet|ctrl+PageUp
start|First cell|ctrl+Home
end|Last used cell|ctrl+End
sum|AutoSum|alt+=
function|Insert Function|shift+F3
recalc|Recalculate|F9
absolute|Cycle reference type while editing formula|F4
formulas|Show formulas|ctrl+`
fill|Fill down|ctrl+d
format|Format Cells|ctrl+1
bold|Bold|ctrl+b
italic|Italic|ctrl+i
percent|Percentage format|ctrl+shift+5
currency|Currency format|ctrl+shift+4
number|Number format|ctrl+shift+1
filter|Toggle filter|ctrl+shift+l
table|Create table|ctrl+t
find|Find|ctrl+f
save|Save|ctrl+s
print|Print dialog|ctrl+p
spell|Spelling|F7
'''), [
    ('Navigation and Entry', 'edit goto nextsheet prevsheet start end'),
    ('Formulas', 'sum function recalc absolute formulas fill'),
    ('Formatting', 'format bold italic percent currency number'),
    ('Data Review', 'filter table find goto nextsheet prevsheet'),
    ('Output and Checks', 'save print spell formulas start end'),
], platforms=['windows'], notes='Excel desktop for Windows, default English keymap. Formula-reference cycling needs formula-edit context.')

native('word', 'Microsoft Word', 'productivity', 'WINWORD.EXE', '',
       'https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word', commands('''
bold|Bold|ctrl+b
italic|Italic|ctrl+i
underline|Underline|ctrl+u
save|Save|ctrl+s
undo|Undo|ctrl+z
redo|Redo|ctrl+y
find|Navigation search|ctrl+f
goto|Go To|ctrl+g
start|Document start|ctrl+Home
end|Document end|ctrl+End
all|Select all|ctrl+a
replace|Replace|ctrl+h
h1|Heading 1|ctrl+alt+1
h2|Heading 2|ctrl+alt+2
normal|Normal style|ctrl+shift+n
left|Align left|ctrl+l
center|Center|ctrl+e
right|Align right|ctrl+r
track|Track changes|ctrl+shift+e
comment|New comment|ctrl+alt+m
spell|Spelling and grammar|F7
footnote|Insert footnote|ctrl+alt+f
endnote|Insert endnote|ctrl+alt+d
print|Print dialog|ctrl+p
'''), [
    ('Drafting', 'bold italic underline save undo redo'),
    ('Navigation', 'find goto start end all replace'),
    ('Styles and Layout', 'h1 h2 normal left center right'),
    ('Review', 'track comment spell find replace save'),
    ('References and Output', 'footnote endnote print save start end'),
], platforms=['windows'])

native('powerpoint', 'Microsoft PowerPoint', 'productivity', 'POWERPNT.EXE', '',
       'https://support.microsoft.com/en-us/accessibility/powerpoint/use-keyboard-shortcuts-to-create-powerpoint-presentations', commands('''
new|New slide|ctrl+m
duplicate|Duplicate selection|ctrl+d
group|Group|ctrl+g
ungroup|Ungroup|ctrl+shift+g
save|Save|ctrl+s
undo|Undo|ctrl+z
bold|Bold|ctrl+b
italic|Italic|ctrl+i
left|Align text left|ctrl+l
center|Center text|ctrl+e
right|Align text right|ctrl+r
link|Insert hyperlink|ctrl+k
start|Start slideshow|F5
current|Slideshow from current slide|shift+F5
next|Next slide in slideshow|ArrowRight
prev|Previous slide in slideshow|ArrowLeft
black|Black screen during slideshow|b
end|End slideshow|Escape
spell|Spelling|F7
print|Print dialog|ctrl+p
find|Find|ctrl+f
comment|New comment|ctrl+alt+m
'''), [
    ('Slide Building', 'new duplicate group ungroup save undo'),
    ('Text Layout', 'left center right group ungroup duplicate'),
    ('Text and Links', 'bold italic link left center right'),
    ('Presenter', 'start current next prev black end'),
    ('Review and Output', 'spell print find comment save undo'),
], platforms=['windows'], notes='Presenter theme needs slideshow context; other themes need editing context.')

native('notion', 'Notion', 'productivity', 'Notion.exe', 'notion.id',
       'https://www.notion.com/help/keyboard-shortcuts', commands('''
bold|Bold|primary+b
italic|Italic|primary+i
underline|Underline|primary+u
link|Link|primary+k
code|Inline code|primary+e
strike|Strikethrough|primary+shift+s
h1|Heading 1|primary+alt+1
h2|Heading 2|primary+alt+2
text|Text block|primary+alt+0
todo|To-do block|primary+alt+4
bullet|Bullet list|primary+alt+5
number|Numbered list|primary+alt+6
search|Search / quick switcher|primary+p
back|Back|primary+[
forward|Forward|primary+]
find|Find in page|primary+f
url|Copy page URL|primary+l
new|New page|primary+n
prev|Previous database page in peek|ctrl+k|ctrl+shift+k
next|Next database page in peek|ctrl+j|ctrl+shift+j
comment|Comment|primary+shift+m
dark|Toggle dark mode|primary+shift+l
'''), [
    ('Writing', 'bold italic underline link code strike'),
    ('Blocks', 'h1 h2 text todo bullet number'),
    ('Navigation', 'search back forward find url new'),
    ('Database Review', 'prev next find search url back'),
    ('Collaboration', 'comment url find search dark back'),
], notes='English/QWERTY desktop keymap. Database previous/next commands require database peek view; formatting commands require an editing selection.')

for slug, name, win, mac, source in [
    ('chrome', 'Google Chrome', 'chrome.exe', 'com.google.Chrome', 'https://support.google.com/chrome/answer/157179'),
    ('firefox', 'Mozilla Firefox', 'firefox.exe', 'org.mozilla.firefox', 'https://support.mozilla.org/en-US/kb/keyboard-shortcuts-perform-firefox-tasks-quickly'),
]:
    native(slug, name, 'web-communication', win, mac, source, commands('''
new|New tab|primary+t
close|Close tab|primary+w
reopen|Reopen closed tab|primary+shift+t
next|Next tab|ctrl+Tab
prev|Previous tab|ctrl+shift+Tab
address|Address bar|primary+l
find|Find in page|primary+f
bookmark|Bookmark page|primary+d
reload|Reload|primary+r
save|Save page|primary+s
print|Print dialog|primary+p
zoom|Zoom in|primary+=
unzoom|Zoom out|primary+-
actual|Reset zoom|primary+0
down|Page down|PageDown
up|Page up|PageUp
nextfield|Next focus target|Tab
prevfield|Previous focus target|shift+Tab
stop|Stop loading / dismiss|Escape
dev|Developer tools|ctrl+shift+i|primary+alt+i
console|Developer console|ctrl+shift+j|primary+alt+j
source|Page source|ctrl+u|primary+alt+u
'''), [
        ('Tabs', 'new close reopen next prev address'),
        ('Research', 'find bookmark address save print reopen'),
        ('Reading', 'zoom unzoom actual down up find'),
        ('Forms and Navigation', 'nextfield prevfield address reload stop find'),
        ('Developer Tools', 'dev console source reload address find'),
    ], notes='Browser-level commands only; no URL detection or automatic web-app profiles.')
    if slug == 'firefox':
        APPS[-1]['commands']['console'].update(windows='ctrl+shift+k', macos='primary+alt+k')
        APPS[-1]['commands']['source']['macos'] = 'primary+u'

native('outlook', 'Microsoft Outlook (classic)', 'web-communication', 'OUTLOOK.EXE', '',
       'https://support.microsoft.com/en-us/accessibility/outlook/keyboard-shortcuts-for-outlook', commands('''
reply|Reply|ctrl+r
replyall|Reply all|ctrl+shift+r
forward|Forward|ctrl+f
read|Mark read|ctrl+q
unread|Mark unread|ctrl+u
next|Next item|ctrl+.
new|New message|ctrl+shift+m
bold|Bold|ctrl+b
italic|Italic|ctrl+i
link|Insert link|ctrl+k
save|Save draft|ctrl+s
names|Check names|ctrl+k
mail|Mail view|ctrl+1
calendar|Calendar view|ctrl+2
appointment|New appointment|ctrl+shift+a
meeting|New meeting|ctrl+shift+q
search|Search|ctrl+e
advanced|Advanced Find|ctrl+shift+f
folder|Go to folder|ctrl+y
people|People view|ctrl+3
print|Print dialog|ctrl+p
'''), [
    ('Inbox Triage', 'reply replyall forward read unread next'),
    ('Compose', 'new bold italic link save names'),
    ('Calendar', 'calendar appointment meeting mail search next'),
    ('Search and Organization', 'search advanced folder people read unread'),
    ('Meeting Preparation', 'calendar meeting appointment people search print'),
], platforms=['windows'], notes='Classic Outlook for Windows only, not New Outlook or Outlook Web. Compose commands depend on body/header focus. No send action is included.')

native('teams', 'Microsoft Teams', 'web-communication', 'ms-teams.exe', 'com.microsoft.teams2',
       'https://support.microsoft.com/en-us/accessibility/microsoft-teams/keyboard-shortcuts-for-microsoft-teams', commands('''
mute|Toggle mute|primary+shift+m
camera|Toggle camera|primary+shift+o
hand|Raise/lower hand|primary+shift+k
share|Open sharing tray|primary+shift+e
search|Search|primary+e
new|New chat|primary+n
filter|Filter|primary+shift+f
help|Show keyboard shortcuts|primary+.
next|Next section|ctrl+F6|primary+F6
prev|Previous section|ctrl+shift+F6|primary+shift+F6
zoom|Zoom in|primary+=
unzoom|Zoom out|primary+-
actual|Reset zoom|primary+0
'''), [
    ('Meeting Controls', 'mute camera hand share help search'),
    ('Chat', 'new search filter next prev help'),
    ('Navigation', 'search filter next prev actual help'),
    ('Presentation', 'share mute camera hand zoom unzoom'),
    ('Reading and Collaboration', 'search new zoom unzoom actual help'),
], platforms=['windows'], notes='New Teams for Windows, default shortcut layout. Microsoft changes layouts; check the in-app shortcut sheet. Sharing tray is not automatic broadcast.')

native('zoom', 'Zoom Workplace', 'web-communication', 'Zoom.exe', 'us.zoom.xos',
       'https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0067050', commands('''
mute|Toggle microphone|alt+a|primary+shift+a
video|Toggle video|alt+v|primary+shift+v
hand|Raise/lower hand|alt+y|alt+y
chat|Show/hide chat|alt+h|primary+shift+h
participants|Show/hide participants|alt+u|primary+u
invite|Invite dialog|alt+i|primary+i
share|Open sharing / stop current share|alt+s|primary+shift+s
pause|Pause/resume share|alt+t|primary+shift+t
gallery|Gallery view|alt+F2|primary+shift+w
speaker|Speaker view|alt+F1|primary+shift+w
full|Enter/exit fullscreen|alt+f|primary+shift+f
record|Start/stop local recording|alt+r|primary+shift+r
recpause|Pause/resume recording|alt+p|primary+shift+p
'''), [
    ('Meeting Controls', 'mute video hand chat participants invite'),
    ('Host Workspace', 'participants chat invite mute video hand'),
    ('Screen Sharing', 'share pause mute video chat participants'),
    ('Participant Navigation', 'participants chat gallery speaker full hand'),
    ('Recording and View', 'record recpause gallery speaker full mute'),
], notes='Use Zoom default shortcut settings. macOS speaker/gallery share a toggle. Recording requires meeting permission; sharing shortcut can stop an active share. No leave/end-meeting action is included.')
