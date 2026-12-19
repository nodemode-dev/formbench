CATALOGUE = {"formportal": "formai"}
RECORDED_AS = {"formportal": ("formai", "formportal"), "formdeck": ("formdeck", "formslide")}


def catalogue_id(product: str) -> str:
    return CATALOGUE.get(product, product)


def recorded_as(product: str) -> tuple[str, ...]:
    return RECORDED_AS.get(product, (product,))
