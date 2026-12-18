WINDOW_PORT_MAX = 7999

FAMILY = {
    "formanything": ("FormAnything", (6269, 6270, 8269)),
    "format": ("FormAT", (5490, 8490)),
    "formavatar": ("FormAvatar", (6320, 8420)),
    "formblocks": ("FormBlocks", (5410, 8410)),
    "formcad": ("FormCAD", (5290, 5291, 8290)),
    "formcel": ("FormCel", (5199, 8199)),
    "formchem": ("FormChem", (5220, 8220)),
    "formcite": ("FormCite", (5330, 8330)),
    "formcraft": ("FormCraft", (5400, 8400)),
    "formcut": ("FormCut", (3040, 8040)),
    "formdam": ("FormDAM", (5173, 8000)),
    "formdeck": ("FormDeck", (5197, 8197)),
    "formdepth": ("FormDepth", (5294, 8294)),
    "formdesign": ("FormDesign", (5196, 8196)),
    "formencoder": ("FormEncoder", (5270, 8270)),
    "formext": ("Form.ext", (5640, 8640)),
    "formfabric": ("FormFabric", (5380, 8380)),
    "formledger": ("FormLedger", (5340, 8340)),
    "formlingo": ("FormLingo", (5430, 5431, 8430)),
    "formlit": ("FormLit", (5390, 8390)),
    "formmark": ("FormMark", (5440, 5441, 8440)),
    "formmcp": ("FormMCP", (5620, 5625)),
    "formmd": ("Form.md", (5750, 8750)),
    "formmorpheus": ("FormMorpheus", (5194, 9494)),
    "formnet": ("FormNET", (5186, 8760, 8761)),
    "formpath": ("FormPath", (5230, 8230)),
    "formpdf": ("FormPDF", (5198, 8198)),
    "formportal": ("FormPortal", (3250,)),
    "formpromo": ("FormPromo", (8350,)),
    "formpublisher": ("FormPublisher", (5280, 8280)),
    "formrec": ("FormREC", (8770, 8776)),
    "formref": ("FormRef", (5320, 8320)),
    "formrig": ("FormRig", (5370, 8370)),
    "formsculpt": ("FormSculpt", (5260, 8260)),
    "formshot": ("FormShot", (5300, 8300)),
    "formskills": ("FormSkills", (5630,)),
    "formslot": ("FormSlot", ()),
    "formsocial": ("FormSocial", (5760, 8790)),
    "formsubstrate": ("FormSubstrate", (5650, 5655, 8761)),
    "formsurface": ("FormSurface", (5176, 8766)),
    "formtools": ("FormTools", (5360, 8360)),
    "formtray": ("FormTray", (5610,)),
    "formtxt": ("FormTxt", (5210, 8210)),
    "formvfx": ("FormVFX", (5250, 8250)),
    "formvis": ("FormVis", (5190, 8190)),
    "formwav": ("FormWav", (3060, 8060)),
    "formweb": ("FormWeb", (5240, 8240)),
}

CATALOGUE = {"formportal": "formai"}
RECORDED_AS = {"formportal": ("formai", "formportal"), "formdeck": ("formdeck", "formslide")}


def catalogue_id(product: str) -> str:
    return CATALOGUE.get(product, product)


def recorded_as(product: str) -> tuple[str, ...]:
    return RECORDED_AS.get(product, (product,))


def table(skip_ports: set[int]) -> list[dict]:
    out = []
    for pid, (name, ports) in FAMILY.items():
        usable = [p for p in ports if p not in skip_ports]
        out.append({
            "id": pid,
            "name": name,
            "windowPort": next((p for p in usable if p <= WINDOW_PORT_MAX), 0),
            "enginePort": next((p for p in usable if p > WINDOW_PORT_MAX), 0),
            "shared": [p for p in ports if p in skip_ports],
        })
    return out
