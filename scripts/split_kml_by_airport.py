"""
Split KML file by airport with procedures subfolder.
Creates individual KML files for each airport that has a Procedures subfolder.
"""

import xml.etree.ElementTree as ET
from pathlib import Path
import re

# KML namespace
NS = {
    'kml': 'http://www.opengis.net/kml/2.2',
    'gx': 'http://www.google.com/kml/ext/2.2',
    'atom': 'http://www.w3.org/2005/Atom'
}

def extract_icao_code(folder_name):
    """Extract ICAO code from folder name like 'EDDB - BERLIN-BRANDENBURG'"""
    match = re.match(r'^([A-Z]{4})\s*-', folder_name)
    if match:
        return match.group(1)
    return None

def has_procedures_subfolder(folder_elem):
    """Check if a folder contains a Procedures subfolder"""
    for subfolder in folder_elem.findall('kml:Folder', NS):
        name_elem = subfolder.find('kml:name', NS)
        if name_elem is not None and name_elem.text == 'Procedures':
            return True
    return False

def strip_namespaces(element):
    """Recursively strip namespace prefixes from element tags"""
    # Remove namespace from tag
    if '}' in element.tag:
        element.tag = element.tag.split('}', 1)[1]
    
    # Remove namespace declarations from attributes (keep only essential ones at root)
    attribs_to_remove = []
    attribs_to_add = {}
    
    for attrib in list(element.attrib.keys()):  # Convert to list to avoid iteration issues
        if attrib.startswith('{'):
            # Keep the attribute but remove namespace prefix
            clean_attrib = attrib.split('}', 1)[1] if '}' in attrib else attrib
            attribs_to_add[clean_attrib] = element.attrib[attrib]
            attribs_to_remove.append(attrib)
    
    # Remove old namespaced attributes
    for attrib in attribs_to_remove:
        del element.attrib[attrib]
    
    # Add cleaned attributes
    for attrib, value in attribs_to_add.items():
        element.attrib[attrib] = value
    
    # Recursively process children
    for child in element:
        strip_namespaces(child)
    
    return element

def create_kml_document(airport_folder, styles):
    """Create a new KML document with the airport folder and styles"""
    # Create root kml element
    kml = ET.Element('kml')
    kml.set('xmlns', NS['kml'])
    kml.set('xmlns:gx', NS['gx'])
    kml.set('xmlns:atom', NS['atom'])
    
    document = ET.SubElement(kml, 'Document')
    
    # Get airport name for document
    name_elem = airport_folder.find('kml:name', NS)
    doc_name = ET.SubElement(document, 'name')
    doc_name.text = name_elem.text if name_elem is not None else 'Airport Procedures'
    
    # Deep copy and strip namespaces from styles
    import copy
    for style in styles:
        style_copy = copy.deepcopy(style)
        strip_namespaces(style_copy)
        document.append(style_copy)
    
    # Deep copy and strip namespaces from airport folder
    folder_copy = copy.deepcopy(airport_folder)
    strip_namespaces(folder_copy)
    document.append(folder_copy)
    
    return kml

def main():
    # Input and output paths
    input_file = Path('data/kml/apt_rpp_procedures.kml')
    output_dir = Path('data/kml/airports')
    output_dir.mkdir(parents=True, exist_ok=True)
    
    print(f"Reading {input_file}...")
    tree = ET.parse(input_file)
    root = tree.getroot()
    
    # Find the Document element
    document = root.find('kml:Document', NS)
    if document is None:
        print("Error: No Document element found in KML")
        return
    
    # Extract all style elements (they're at the beginning of the document)
    styles = []
    for child in document:
        tag_local = child.tag.split('}')[-1]  # Get local tag name without namespace
        if tag_local in ['Style', 'StyleMap'] or 'Style' in tag_local:
            styles.append(child)
    
    print(f"Found {len(styles)} style elements")
    
    # Find all airport folders
    folders = document.findall('kml:Folder', NS)
    print(f"Found {len(folders)} top-level folders")
    
    created_files = []
    
    for folder in folders:
        name_elem = folder.find('kml:name', NS)
        if name_elem is None:
            continue
        
        folder_name = name_elem.text
        
        # Check if this folder has a Procedures subfolder
        if has_procedures_subfolder(folder):
            icao_code = extract_icao_code(folder_name)
            
            if icao_code:
                # Create a new KML document for this airport
                new_kml = create_kml_document(folder, styles)
                
                # Create output filename
                output_file = output_dir / f"{icao_code}_procedures.kml"
                
                # Write the file
                tree = ET.ElementTree(new_kml)
                ET.indent(tree, space='\t', level=0)  # Pretty print
                tree.write(output_file, encoding='UTF-8', xml_declaration=True)
                
                print(f"✓ Created {output_file} for {folder_name}")
                created_files.append(output_file.name)
            else:
                print(f"⚠ Could not extract ICAO code from: {folder_name}")
    
    print(f"\n{'='*60}")
    print(f"Created {len(created_files)} airport procedure files:")
    for filename in sorted(created_files):
        print(f"  - {filename}")
    print(f"Output directory: {output_dir.absolute()}")
    print(f"{'='*60}")

if __name__ == '__main__':
    main()
