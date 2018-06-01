CREATE TABLE IF NOT EXISTS planets
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		star_id INT NOT NULL,
		name varchar(255) CHARACTER SET utf8,
		environment varchar(30) CHARACTER SET utf8 DEFAULT "barren",
		size varchar(30) CHARACTER SET utf8 DEFAULT "medium",
		special TEXT CHARACTER SET utf8 DEFAULT "none",
		max_pop FLOAT NOT NULL DEFAULT 0,
		owner_id INT,
		industry FLOAT DEFAULT 0,
		population FLOAT DEFAULT 0,
		defense FLOAT DEFAULT 0,
		clean_eco FLOAT DEFAULT 0,
		pollution FLOAT DEFAULT 0,
		focus varchar(30) CHARACTER SET utf8 DEFAULT "industryResources",
        shipResources INT DEFAULT 0,
        defenseResources INT DEFAULT 0,
        industryResources INT DEFAULT 100,
        ecoResources INT DEFAULT 0,
        researchResources INT DEFAULT 0,
 		PRIMARY KEY (id)
	);